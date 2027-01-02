import { signal } from '@muze-labs/simplyflow-state'
import { bind } from '@muze-labs/simplyflow-bind'

let binding
afterEach(() => {
    binding?.destroy()
    document.body.replaceChildren()
})

it('turns visible HTML examples into matching templates and retains ordinary links', async () => {
    document.body.innerHTML = `
        <nav data-flow-list="names">
            <b data-flow-template="current" data-flow-match="Sam">Selected</b>
            <a rel="next" href="#next" data-flow-template data-flow-field=":value">Example</a>
        </nav>`
    const nav = document.querySelector('nav')
    expect(nav.querySelector('a').textContent).toBe('Example')
    const root = signal({ names: [] })
    binding = bind({ root })
    expect(nav.textContent.trim()).toBe('')
    root.names.push('Sam', 'Jo')
    await binding.whenIdle()
    expect(nav.querySelector('b').textContent).toBe('Selected')
    expect(nav.querySelector('a[rel="next"]').textContent).toBe('Jo')
    root.names[1] = 'Sam'
    await binding.whenIdle()
    expect(nav.querySelectorAll('b')).toHaveLength(2)
    expect(nav.querySelector('a')).toBeNull()
})

const circle = `<circle r="4" cx="8" cy="12" data-simply-field="position"
    data-simply-transform="attributes" data-simply-attributes="cx cy"/>`

it.each([
    ['visible shape', circle.replace('<circle', '<circle data-simply-template="point"')],
    ['inline SVG template', `<template>${circle}</template>`],
    ['referenced SVG template', '<template rel="dot"></template>']
])('binds a %s in a shadow tree and updates the same points', async (kind, row) => {
    const host = document.body.appendChild(document.createElement('div'))
    const container = host.attachShadow({ mode: 'open' })
    container.innerHTML = `<svg><defs><template id="dot">${circle}</template></defs>
        <g data-simply-list="points">${row}</g></svg>`
    const group = container.querySelector('g')
    if (kind === 'visible shape') {
        expect(group.querySelector('circle').getAttribute('cy')).toBe('12')
    }
    const root = signal({ points: [{ position: { cx: 10, cy: 20 } }] })
    binding = bind({ container, root, attribute: 'data-simply' })
    await binding.whenIdle()
    const first = group.querySelector('circle')
    expect(first).toBeInstanceOf(SVGElement)
    expect(first.getAttribute('cy')).toBe('20')
    root.points[0].position.cy = 37
    root.points.push({ position: { cx: 90, cy: 40 } })
    await binding.whenIdle()
    expect(group.querySelector('circle')).toBe(first)
    expect(first.getAttribute('cy')).toBe('37')
    expect(group.querySelectorAll('circle')).toHaveLength(2)
    expect(group.lastElementChild.getAttribute('cx')).toBe('90')
    root.points.shift()
    await binding.whenIdle()
    expect(group.querySelectorAll('circle')).toHaveLength(1)
    expect(group.querySelector('circle').getAttribute('cx')).toBe('90')
})

it('keeps nested examples local to each row in a dynamically added SVG', async () => {
    const root = signal({ groups: [{ dots: [{ position: { cx: 13, cy: 42 } }] }] })
    binding = bind({ root, attribute: 'data-simply' })
    document.body.innerHTML = `<svg data-simply-list="groups">
        <g data-simply-template data-simply-list="dots">
            <template>${circle}</template>
        </g>
    </svg>`
    await binding.whenIdle()
    expect(document.querySelector('circle').getAttribute('cy')).toBe('42')
})

it('scopes nested example fields inside an HTML template and keeps its source reusable', async () => {
    document.body.innerHTML = `
        <template id="row">
            <section data-flow-map="labels">
                <span data-flow-template data-flow-field=":value">Example</span>
            </section>
        </template>
        <main data-flow-list="items"><template rel="row"></template></main>`
    const root = signal({ items: [{ labels: { a: 'A' } }, { labels: { b: 'B' } }] })
    binding = bind({ root })
    await binding.whenIdle()
    const rows = document.querySelectorAll('section[data-flow-template="row"]')
    expect(Array.from(rows, row => row.textContent.trim())).toEqual(['A', 'B'])
    expect(document.getElementById('row').content.querySelector('span').textContent).toBe('Example')
})

it('preserves the single root rule for SVG template wrappers', () => {
    document.body.innerHTML = `<svg data-flow-list="points">
        <template><circle/><circle/></template>
    </svg>`
    expect(() => bind({ root: signal({ points: [1] }) })).toThrow(/single root/)
})
