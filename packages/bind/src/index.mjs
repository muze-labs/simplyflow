import { diagnostic } from './diagnostic.mjs'
import { throttledEffect, destroy } from '@muze-labs/simplyflow-state'
import { escape_html, fixed_content, attributes } from './transformers.mjs'
import { commandKeyPaths, setItemKey } from './item-key.mjs'
import { releaseDomBinding } from './dom.mjs'
import * as render from './render.mjs'
import { DEP } from '@muze-labs/simplyflow-state/symbols'

// Keep example markup visible until binding starts. Move the original nodes
// into an inert HTML template so nested bindings keep their own row scope
// and SVG nodes keep their namespace.
function prepareTemplates(container, attribute)
{
    const marker = attribute + '-template'
    const candidates = container.querySelectorAll('template,[' + marker + ']')
    if (!candidates.length) {
        return
    }
    const hosts = ['list', 'map', 'field', 'edit']
        .map(kind => '[' + attribute + '-' + kind + ']').join(',')
    for (const source of candidates) {
        if (source.localName === 'template' && source.content) {
            continue
        }
        // Rendered roots also carry the marker for template inspection.
        if (source[DEP.TEMPLATE]) {
            continue
        }
        const wrapper = source.localName === 'template'
        if (!wrapper && !source.parentElement?.matches(hosts)) {
            continue
        }
        const template = source.ownerDocument.createElement('template')
        source.replaceWith(template)
        if (wrapper) {
            // Inside SVG, <template> is an SVG element without .content.
            for (const attr of source.attributes) {
                template.setAttribute(attr.name, attr.value)
            }
            template.content.append(...source.childNodes)
        } else {
            // Only template controls move. A link's rel belongs to the link.
            for (const name of [marker, attribute + '-match', attribute + '-link']) {
                if (source.hasAttribute(name)) {
                    template.setAttribute(name, source.getAttribute(name))
                    source.removeAttribute(name)
                }
            }
            template.content.append(source)
        }
    }
}

/**
 * Implements one way databinding, updating dom elements with matching attributes
 * to changes in signals (see state.mjs)
 * 
 * @class
 */
class SimplyBind
{
    #pendingUpdates = 0
    #idleWaiters = []
    #idleTimer = null

    
    /**
     * @param Object options - a set of options for this instance, options may include:
     *  - root (signal) (required) - the root data object that contains al signals that can be bound
     *  - container (Element or ShadowRoot) - the dom element to use as the root for all bindings
     *  - attribute (string) - the prefix for the field, edit, list and map attributes, e.g. 'data-bind'
     *  - transformers (object name:function) - a map of transformer names and functions
     *  - app (object) - optional owning app, available as this.app in transformers
     *  - render (object with field, list and map properties); edit uses field renderers
     */
    constructor(options)
    {
        /**
         * A map of elements and the data bindings on each, in the form of
         * the connectedSignal returned by the (throttled)Effect.
         * @type {Map}
         * @public
         */
        this.bindings = new Map()

        const defaultTransformers = {
                escape_html,
                fixed_content,
                attributes
        }
        const defaultOptions = {
            container: document.body,
            attribute: 'data-flow',
            transformers: defaultTransformers,
            render: {
                field: [render.field],
                list: [render.list],
                map: [render.map]
            },
            renderers: {
                'INPUT':render.input,
                'TEXTAREA':render.input,
                'BUTTON':render.button,
                'SELECT':render.select,
                'A':render.anchor,
                'IMG':render.image,
                'IFRAME':render.iframe,
                'META':render.meta,
                'TEMPLATE':null,
                '*':render.element
            },
            twoway: false
        }
        if (!options?.root) {
            throw new Error('🌊 simplyflow/bind: bind needs at least options.root set')
        }
        this.app = options.app
        this.options = Object.assign({}, defaultOptions, options)
        if (options.transformers) {
            this.options.transformers = Object.assign({}, defaultTransformers, options?.transformers)
        } else {
            this.options.transformers = defaultTransformers
        }
        const attribute      = this.options.attribute
        const bindAttributes = [attribute+'-field',attribute+'-edit',attribute+'-list',attribute+'-map']

        const getBindingAttribute = (el) => {
            const foundAttribute = bindAttributes.find(attr => el.hasAttribute(attr))
            if (!foundAttribute) {
                console.error('🌊 simplyflow/bind: No matching attribute found',el,bindAttributes)
            }
            return foundAttribute
        }

        // sets up the effect that updates the element if its
        // data binding value changes
        const renderElement = (el, refreshTemplate) => {
            this.bindings.set(el, throttledEffect(() => {
                if (!el.isConnected) {
                    // el is no longer part of this document
                    this.releaseBinding(el)
                    // doing this here instead of in a mutationobserver
                    // allows an element to be temporary removed and then inserted
                    // without the binding having to be reset
                    return
                }
                let context = {
                    templates: Array.from(el.children).filter(child => child.localName === 'template'),
                    attribute: getBindingAttribute(el),
                    refreshTemplate
                }
                refreshTemplate = undefined
                context.edit = context.attribute === this.options.attribute+'-edit'
                context.path = this.getBindingPath(el)
                context.value = getValueByPath(this.options.root, context.path)
                context.element = el
                track(el, context)
                runTransformers(context)
            }, 50, { schedule: this.scheduleUpdate }))
        }

        // finds and runs applicable render transformers
        // creates a stack of transformers, calls the topmost
        // each transformer can opt to call the next or not
        // transformers should return the context object (possibly altered)
        const runTransformers = (context) => {
            let transformers
            switch(context.attribute) {
                case this.options.attribute+'-field':
                case this.options.attribute+'-edit':
                    transformers = Array.from(this.options.render.field)
                    break
                case this.options.attribute+'-list':
                    transformers = Array.from(this.options.render.list)
                    break
                case this.options.attribute+'-map':
                    transformers = Array.from(this.options.render.map)
                    break
                default:
                    throw new Error('🌊 simplyflow/bind: invalid binding attribute ' + context.attribute,
                        { cause: context.element })
            }
            transformers.push(...this.getNamedTransformers(context.element)
                .map(transformer => getTransformerPhase(transformer, 'render'))
                .filter(Boolean))
            runTransformerStack.call(this, transformers, context)
        }

        this.rerender = (element, template) => {
            if (!template || !this.observer || !this.options.container.contains(element)) {
                return false
            }
            const standalone = element[DEP.TEMPLATE] === template && element[DEP.RERENDER]
            const roots = standalone ? [element] :
                Array.from(element.childNodes).filter(child => child[DEP.TEMPLATE] === template)
            if (!roots.length || roots.some(root => root.contains(root.ownerDocument.activeElement))) {
                return false
            }
            if (standalone) {
                standalone()
            } else {
                const previous = this.bindings.get(element)
                if (!previous) {
                    return false
                }
                renderElement(element, template)
                destroy(previous)
            }
            for (const node of this.bindings.keys()) {
                if (!node.isConnected && roots.some(root => root.contains(node))) {
                    this.releaseBinding(node, true)
                }
            }
            return true
        }

        const selector = bindAttributes.map(name => `[${name}]`).join(',')
        this.rebindListItem = item => {
            // Finish moving rows before re-reading their updated binding paths.
            queueMicrotask(() => {
                if (!this.observer || !this.options.container.contains(item)) {
                    return
                }
                for (const node of [item, ...item.querySelectorAll(selector)]) {
                    const previous = this.bindings.get(node)
                    if (previous) {
                        renderElement(node)
                        destroy(previous)
                    }
                }
            })
        }

        // given a set of elements with data bind attribute
        // this renders each of those elements
        const applyBindings = (bindings) => {
            for (let bindingEl of bindings) {
                if (!this.bindings.get(bindingEl)) { // bindingEl may have moved from somewhere else in this document
                    renderElement(bindingEl)
                }
            }
        }

        // this handles the mutation observer changes
        // if any element is added, and has a data bind attribute
        // it applies that data binding
        const updateBindings = (changes) => {
            for (const change of changes) {
                if (change.type=="childList" && change.addedNodes) {
                    for (let node of change.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            // applyTemplate already prepared rendered rows.
                            if (!node[DEP.TEMPLATE]) {
                                prepareTemplates(node, attribute)
                            }
                            let bindings = Array.from(node.querySelectorAll(selector))
                            if (node.matches(selector)) {
                                bindings.unshift(node)
                            }
                            if (bindings.length) {
                                applyBindings(bindings)
                            }
                        }
                    }
                }
            }
        }

        // this responds to elements getting added to the dom
        // and if any have data bind attributes, it applies those bindings
        this.observer = new MutationObserver((changes) => {
            updateBindings(changes)
        })

        prepareTemplates(this.options.container, attribute)
        this.observer.observe(this.options.container, {
            subtree: true,
            childList: true
        })

        // this finds elements with data binding attributes and applies those bindings
        // must come after setting up the observer, or included templates
        // won't trigger their own bindings
        const bindings = this.options.container.querySelectorAll(
            ':is(['+this.options.attribute+'-field]'+
            ',['+this.options.attribute+'-edit]'+
            ',['+this.options.attribute+'-list]'+
            ',['+this.options.attribute+'-map]):not(template)'
        )
        try {
            if (bindings.length) {
                applyBindings(bindings)
            }
        } catch (error) {
            this.destroy()
            throw error
        }

    }

    /**
     * Finds the first matching template and creates a new DocumentFragment
     * with the correct data bind attributes in it (prepends the current path)
     * @param Context context
     * @return DocumentFragment
     */
    applyTemplate(context)
    {
        const path      = context.path
        const parent    = context.parent
        const templates = context.templates
        const list      = context.list
        const index     = context.index
        const value     = list ? list[index] : context.value

        let template = this.findTemplate(templates, value)
        if (!template) {
            let result = new DocumentFragment()
            result.innerHTML = '<!-- no matching template -->'
            return result
        }
        const content = template.content
        const hasRootText = Array.from(content.childNodes).some(node =>
            node.nodeType === Node.TEXT_NODE && /[^\t\n\f\r ]/.test(node.data)
        )
        if (content.childElementCount > 1 || hasRootText) {
            throw new Error(
                '🌊 simplyflow/bind: template must be empty or contain a single root element',
                { cause: template }
            )
        }

        const attribute = this.options.attribute
        const clone = content.cloneNode(true)
        prepareTemplates(clone, attribute)
        let root = clone.firstElementChild
        if (!root) {
            const params = new URLSearchParams({ 'simply-template': template.id })
            root = template.ownerDocument.createComment(` ${params} `)
            clone.replaceChildren(root)
        } else if (template.id) {
            root.setAttribute(attribute+'-template', template.id)
        } else {
            root.removeAttribute(attribute+'-template')
        }

        const attributes = [attribute+'-field',attribute+'-edit',attribute+'-list',attribute+'-map']
        const bindings = clone.querySelectorAll(`[${attribute}-field],[${attribute}-edit],[${attribute}-list],[${attribute}-map]`)
        for (let binding of bindings) {
            if (binding.tagName=='TEMPLATE') {
                continue
            }
            const attr = attributes.find(attr => binding.hasAttribute(attr))
            let bind = binding.getAttribute(attr)
            bind = this.applyLinks(template.links, bind)
            if (bind.substring(0, ':root.'.length)==':root.') {
                binding.setAttribute(attr, bind.substring(':root.'.length))
            } else if (bind==':value' && index!=null) {
                binding.setAttribute(attr, path+'.'+index)
            } else if (index!=null) {
                binding.setAttribute(attr, path+'.'+index+'.'+bind)
            } else {
                binding.setAttribute(attr, parent+bind)
            }
        }
        this.applyTemplateCommandValues(clone, template.links, path, index)
        if (typeof index !== 'undefined') {
            setItemKey(root, attribute+'-key', index)
        }
        // keep track of the used template and value reference, so list items can be
        // reused when an array insertion shifts their numeric index.
        root[DEP.TEMPLATE] = template
        root[DEP.VALUE] = value

        // return clone, not the firstChild, so that all whitespace is cloned as well
        return clone
    }

    applyTemplateCommandValues(fragment, links, path, index)
    {
        const valueAttribute     = this.options.attribute+'-value'
        const valuePathAttribute = this.options.attribute+'-value-path'
        const valueSelector      = '['+valueAttribute+']'
        const elements           = Array.from(fragment.querySelectorAll(valueSelector))

        for (const element of elements) {
            let value = element.getAttribute(valueAttribute)
            value = this.applyLinks(links, value)
            const resolved = templateCommandValue(value, path, index)
            if (!resolved) {
                continue
            }
            if (Object.hasOwn(resolved, 'path')) {
                element.setAttribute(valuePathAttribute, resolved.path)
            } else {
                if (value === ':key' && index != null) {
                    commandKeyPaths.set(element, templateItemPath(path, index))
                }
                element.setAttribute(valueAttribute, resolved.value)
                element.removeAttribute(valuePathAttribute)
            }
        }
    }

    parseLinks(links)
    {
        let result = {}
        links = links.split(';').map(link => link.trim())
        for (let link of links) {
            link = link.split('=')
            result[link[0].trim()] = link[1].trim()
        }
        return result
    }

    applyLinks(links, value)
    {
        for (let link in links) {
            if (value.startsWith(link+'.')) {
                return links[link] + value.substr(link.length)
            } else if (value==link) {
                return links[link]
            }
        }
        return value
    }

    /**
     * Returns the path referenced in either the field, list or map attribute
     * @param HTMLElement el
     * @return string The path referenced, or void
     */
    getBindingPath(el)
    {
        const attributes = [
            this.options.attribute+'-field', 
            this.options.attribute+'-edit',
            this.options.attribute+'-list',
            this.options.attribute+'-map'
        ]
        for (let attr of attributes) {
            if (el.hasAttribute(attr)) {
                return el.getAttribute(attr)
            }
        }
    }

    getNamedTransformers(el)
    {
        const transformAttribute = this.options.attribute+'-transform'
        if (!el.hasAttribute(transformAttribute)) {
            return []
        }
        const appTransformers = this.app?.transformers
        return el.getAttribute(transformAttribute)
            .split(' ')
            .filter(Boolean)
            .map(name => {
                const transformer = appTransformers && Object.hasOwn(appTransformers, name)
                    ? appTransformers[name]
                    : this.options.transformers[name]
                if (!transformer) {
                    const guess = this.options.closest?.(name, [
                        ...Object.keys(this.options.transformers),
                        ...Object.keys(appTransformers || {})
                    ])
                    const hint = guess ? ` Did you mean "${guess}"?` : ''
                    console.warn(diagnostic(
                        `unknown transformer "${name}".${hint} Skipping this transformer.`,
                        'unknown-transformer'
                    ), { cause: el })
                    return null
                }
                return transformer
            })
            .filter(Boolean)
    }

    extractValue(context, value, currentValue)
    {
        if (!context?.element) {
            return value
        }
        const transformers = this.getNamedTransformers(context.element)
            .map(transformer => getTransformerPhase(transformer, 'extract'))
            .filter(Boolean)
            .reverse()
        if (!transformers.length) {
            return value
        }
        delete context.replaceValue
        const extractContext = Object.assign({}, context, {
            value,
            currentValue,
            originalValue: currentValue
        })
        runTransformerStack.call(this, transformers, extractContext)
        context.replaceValue = extractContext.replaceValue
        return extractContext.value
    }

    /**
     * Finds the first template from an array of templates that
     * matches the given value. 
     */
    findTemplate(templates, value)
    {
        const templateMatches = t => {
            // find the value to match against (e.g. data-bind="foo")
            let path = this.getBindingPath(t)
            let currentItem
            if (path) {
                if (path.substr(0,6)==':root.') {
                    currentItem = getValueByPath(this.options.root, path.substring(6))
                } else {
                    currentItem = getValueByPath(value, path)
                }
            } else {
                currentItem = value
            }

            // then check the value against pattern, if set (e.g. data-bind-match="bar")
            const strItem = ''+currentItem
            let matches = t.getAttribute(this.options.attribute+'-match')
            if (matches) {
                if (matches===':empty' && !currentItem) {
                    return t
                } else if (matches===':notempty' && currentItem) {
                    return t
                }
                if (strItem == matches) {
                    return t
                }
            }
            if (!matches) {
                // no data-bind-match is set, so return this template
                return t
            }
        }
        let template = Array.from(templates).find(templateMatches)
        let links = null
        if (template?.hasAttribute(this.options.attribute+'-link')) {
            links = this.parseLinks(template.getAttribute(this.options.attribute+'-link'))
        }
        let rel = template?.getAttribute('rel')
        if (rel) {
            const container = this.options.container
            const replacement = container.querySelector('template#' + CSS.escape(rel))
            if (!replacement) {
                throw new Error(diagnostic(
                    `Could not find template with id ${rel} inside this binding container. Define it here or in app.templates.`,
                    'missing-template'
                ), { cause: template })
            }
            template = replacement
        }
        if (template) {
            template.links = links
        }
        return template
    }

    scheduleUpdate = (run, delay) => {
        this.#pendingUpdates++
        const finish = () => {
            this.#pendingUpdates--
            this.#checkIdle()
        }
        const timer = setTimeout(() => {
            try {
                run()
            } finally {
                finish()
            }
        }, delay)
        return () => {
            clearTimeout(timer)
            finish()
        }
    }

    whenIdle()
    {
        if (!this.observer) {
            return Promise.resolve()
        }
        return new Promise(resolve => {
            this.#idleWaiters.push(resolve)
            this.#checkIdle()
        })
    }

    #checkIdle()
    {
        if (this.#pendingUpdates || !this.#idleWaiters.length || this.#idleTimer !== null) {
            return
        }
        // Let mutation observers bind newly rendered children before settling.
        this.#idleTimer = setTimeout(() => {
            this.#idleTimer = null
            if (!this.#pendingUpdates) {
                this.#resolveIdleWaiters()
            }
        }, 0)
    }

    #resolveIdleWaiters()
    {
        for (const resolve of this.#idleWaiters.splice(0)) {
            resolve()
        }
    }

    releaseBinding(element, flush = false)
    {
        const binding = this.bindings.get(element)
        if (binding) {
            this.bindings.delete(element)
            untrack(element)
            destroy(binding)
            releaseDomBinding(element, flush)
        }
    }

    destroy()
    {
        for (const element of this.bindings.keys()) {
            this.releaseBinding(element)
        }
        this.observer?.disconnect()
        this.observer = null
        clearTimeout(this.#idleTimer)
        this.#idleTimer = null
        this.#resolveIdleWaiters()
    }

}

/**
 * Returns a new instance of SimplyBind. This is the normal start
 * of a data bind flow
 */
export function bind(options)
{
    return new SimplyBind(options)
}

function getTransformerPhase(transformer, phase)
{
    if (typeof transformer === 'function') {
        return phase === 'render' ? transformer : null
    }
    if (transformer && typeof transformer[phase] === 'function') {
        return transformer[phase]
    }
    return null
}

function runTransformerStack(transformers, context)
{
    let next = context => context
    for (let transformer of transformers) {
        next = ((next, transformer) => {
            return (context) => {
                return transformer.call(this, context, next)
            }
        })(next, transformer)
    }
    return next?.(context)
}

const contextsByPath = new Map()
// A row can move before its old binding is released. Remember the group
// it actually joined so we never have to scan unrelated paths.
const groupByElement = new WeakMap()

export function trace(path)
{
    const group = contextsByPath.get(path)
    return group && Array.from(group.values())
}

function track(el, context) {
    untrack(el)
    let group = contextsByPath.get(context.path)
    if (!group) {
        group = new Map()
        contextsByPath.set(context.path, group)
    }
    group.set(el, context)
    groupByElement.set(el, group)
}

function untrack(el) {
    const group = groupByElement.get(el)
    if (group) {
        group.delete(el)
        groupByElement.delete(el)
    }
}

function templateCommandValue(value, path, index)
{
    if (!value || value[0] !== ':') {
        return null
    }
    if (value === ':key') {
        return { value: ''+index }
    }
    if (value === ':value') {
        return { path: templateItemPath(path, index) }
    }
    if (value.startsWith(':value.')) {
        return { path: joinPath(templateItemPath(path, index), value.substring(':value'.length)) }
    }
    if (value.startsWith(':root.')) {
        return { path: value.substring(':root.'.length) }
    }
    return null
}

function templateItemPath(path, index)
{
    if (typeof index === 'undefined') {
        return path
    }
    return joinPath(path, '.'+index)
}

function joinPath(path, suffix)
{
    if (!path) {
        return suffix.replace(/^\./, '')
    }
    return path+suffix
}

/**
 * Returns the value by walking the given path as a json pointer, starting at root
 * if you have a property with a '.' in its name urlencode the '.', e.g: %46
 * 
 * @param HTMLElement root
 * @param string path e.g. 'foo.bar'
 * @return mixed the value found by walking the path from the root object or undefined
 */
export function getValueByPath(root, path)
{
    let parts = path.split('.')
    let curr = root
    let part
    part = parts.shift()
    let prevPart = null
    while (part && curr) {
        part = decodeURIComponent(part)
        if (part=='0' && !Array.isArray(curr)) {
            // ignore so that data-flow-list="nonarray" will work
        } else if (part==':key') {
            curr = prevPart
        } else if (part==':value') {
            // do nothing
        } else if (Array.isArray(curr) && typeof curr[part]=='undefined' && curr[0]) {
            curr = curr[0][part] // so that data-flow-field="array.foo" works
        } else {
            curr = curr[part]
        }
        prevPart = part
        part = parts.shift()
    }
    return curr
}
