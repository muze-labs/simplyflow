import { jest } from '@jest/globals'
import { signal } from '@muze-labs/simplyflow-state'
import { bind, trace } from '@muze-labs/simplyflow-bind'

const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms))

describe('bind can', () => {
  it.each([
    ['field', 'draft'],
    ['list', ['draft', 'other']],
    ['map', { first: 'draft', second: 'other' }]
  ])('refreshes an edited template in a mounted %s', async (kind, items) => {
    document.body.innerHTML = `<template id="card"><b>Old</b></template>
      <main data-flow-${kind}="items">
        <template rel="card" data-flow-match="draft"></template>
        <template><i data-flow-template="stale">Keep</i></template>
      </main>`
    const data = signal({ items })
    const binding = bind({ root: data })
    const host = document.querySelector('main')
    const template = document.getElementById('card')
    const other = host.querySelector('i')
    try {
      expect(host.querySelector('b').getAttribute('data-flow-template')).toBe('card')
      expect(host.querySelector('i[data-flow-template]')).toBeNull()
      template.innerHTML = '<strong data-flow-field=":root.title"></strong>'
      data.title = 'Edited'
      expect(binding.rerender(host, template)).toBe(true)
      await wait()
      expect(host.querySelector('b')).toBeNull()
      expect(host.querySelector('strong').textContent).toBe('Edited')
      expect(host.querySelector('strong').getAttribute('data-flow-template')).toBe('card')
      expect(host.querySelector('i')).toBe(other)
      data.title = 'Still bound'
      await wait()
      expect(host.querySelector('strong').textContent).toBe('Still bound')
    } finally {
      binding.destroy()
    }
  })

  it('preserves items that select an empty template when a two-way list mounts', async () => {
    document.body.innerHTML = `
      <ul data-flow-list="items">
        <template data-flow-match="hide"></template>
        <template><li data-flow-field=":value"></li></template>
      </ul>
    `
    const data = signal({ items: ['A', 'hide', 'B'] })
    const binding = bind({ root: data, twoway: true })
    try {
      expect(Array.from(data.items)).toEqual(['A', 'hide', 'B'])
      await wait()
      const rows = document.querySelectorAll('ul > li')
      expect(Array.from(rows, row => row.textContent)).toEqual(['A', 'B'])
      expect(Array.from(data.items)).toEqual(['A', 'hide', 'B'])
    } finally {
      binding.destroy()
    }
  })

  it('restores cleared rows in place after list data changes', async () => {
    document.body.innerHTML = `<template id="card"><li data-flow-field=":value"></li></template>
      <ul data-flow-list="items"><template data-flow-match="keep"><i>Keep</i></template>
      <template rel="card"></template></ul>`
    const data = signal({ items: ['one', 'keep', 'two'] })
    const binding = bind({ root: data, twoway: true })
    const host = document.querySelector('ul')
    const template = document.getElementById('card')
    const original = template.innerHTML
    const kept = host.querySelector('i')
    try {
      template.innerHTML = ''
      expect(binding.rerender(host, template)).toBe(true)
      const comments = () => Array.from(host.childNodes).filter(node => node.nodeType === Node.COMMENT_NODE)
      expect(comments().map(node => node.data)).toEqual([' simply-template=card ', ' simply-template=card '])
      await wait()
      expect(Array.from(data.items)).toEqual(['one', 'keep', 'two'])
      data.items.splice(0, 1)
      data.items.push('three')
      await wait()
      template.innerHTML = original
      expect(binding.rerender(host, template)).toBe(true)
      await wait()
      expect(comments()).toHaveLength(0)
      expect(host.querySelector('i')).toBe(kept)
      expect(Array.from(host.querySelectorAll('li'), row => row.textContent)).toEqual(['two', 'three'])
      expect(Array.from(data.items)).toEqual(['keep', 'two', 'three'])
    } finally {
      binding.destroy()
    }
  })

  it.each([
    ['field', 'data-flow', 'first'],
    ['map', 'data-flow', { first: 1, second: 2 }],
    ['list', 'data-custom', ['first', 'second']]
  ])(
    'restores an initially empty named %s template with prefix %s',
    (kind, attribute, items) => {
      document.body.innerHTML = `<template id="cart+é&amp;row"></template>
        <main ${attribute}-${kind}="items"><template rel="cart+é&amp;row"></template></main>`
      const binding = bind({ root: signal({ items }), attribute })
      const host = document.querySelector('main')
      const template = document.getElementById('cart+é&row')
      try {
        const markers = Array.from(host.childNodes).filter(node => node.nodeType === Node.COMMENT_NODE)
        expect(markers).toHaveLength(kind === 'field' ? 1 : 2)
        for (const marker of markers) {
          expect(marker.data.trim()).toBe('simply-template=cart%2B%C3%A9%26row')
        }
        template.innerHTML = `<b ${attribute}-template="stale">Restored</b>`
        expect(binding.rerender(host, template)).toBe(true)
        const roots = [...host.querySelectorAll('b')]
        expect(roots).toHaveLength(markers.length)
        for (const root of roots) {
          expect(root.getAttribute(attribute+'-template')).toBe('cart+é&row')
        }
        expect(markers.every(node => !node.isConnected)).toBe(true)
      } finally {
        binding.destroy()
      }
    }
  )

  it('retains a focused edit and commits pending input when the editor retries', async () => {
    document.body.innerHTML = `<template id="card"><input data-flow-edit=":value"></template>
      <main data-flow-list="names"><template rel="card"></template></main>`
    const data = signal({ names: ['original'] })
    const host = document.querySelector('main')
    const template = document.getElementById('card')
    // Keep input within the throttle window regardless of how long focus takes.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now())
    let binding
    try {
      binding = bind({ root: data })
      await wait(0)
      const input = host.querySelector('input')
      template.innerHTML = '<b data-flow-field=":value"></b>'
      input.focus()
      input.value = 'edited'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      expect(binding.rerender(host, template)).toBe(false)
      expect(document.activeElement).toBe(input)
      input.blur()
      expect(binding.rerender(host, template)).toBe(true)
      expect(data.names[0]).toBe('edited')
      expect(binding.bindings.has(input)).toBe(false)
      await wait()
      expect(host.querySelector('b').textContent).toBe('edited')
    } finally {
      clock.mockRestore()
      binding?.destroy()
    }
  })

  it('waits for scheduled list updates and bindings on newly created children', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template><li><input data-flow-edit="label"></li></template>
    </ul>`
    const data = signal({ items: [{ label: 'Before' }] })
    const binding = bind({ root: data })
    try {
      data.items = [{ label: 'After' }, { label: 'Added' }]
      await binding.whenIdle()
      const inputs = document.querySelectorAll('input')
      expect(Array.from(inputs, input => input.value)).toEqual(['After', 'Added'])

      inputs[1].value = 'Edited'
      inputs[1].dispatchEvent(new Event('input', { bubbles: true }))
      await binding.whenIdle()
      expect(data.items[1].label).toBe('Edited')

      data.items = []
      const pending = binding.whenIdle()
      binding.destroy()
      await pending
    } finally {
      binding.destroy()
    }
  })

  it('render simple list', (done) => {
    const source = `
  <ul data-flow-list="menu">
    <template>
<li><a data-flow-field="item"></a></li></template></ul>`
    const data = signal({
      menu: [
        {
          item: {
            innerHTML: 'item 1',
            href:"#item1"
          }
        },
        {
          item: {
            innerHTML: 'item 2',
            href:"#item2"
          }
        },
        { item: "foo" },
        { item: 1 },
        { item: true },
        { item: false },
        { item: 0 }
      ]
    })
    document.body.innerHTML = source
      const databind = bind({
        container: document.body,
        root: data
      })
      const rendered = `
  <ul data-flow-list="menu">
    <template>
<li><a data-flow-field="item"></a></li></template>
<li data-flow-key="0"><a data-flow-field="menu.0.item" href="#item1">item 1</a></li>
<li data-flow-key="1"><a data-flow-field="menu.1.item" href="#item2">item 2</a></li>
<li data-flow-key="2"><a data-flow-field="menu.2.item">foo</a></li>
<li data-flow-key="3"><a data-flow-field="menu.3.item">1</a></li>
<li data-flow-key="4"><a data-flow-field="menu.4.item">true</a></li>
<li data-flow-key="5"><a data-flow-field="menu.5.item">false</a></li>
<li data-flow-key="6"><a data-flow-field="menu.6.item">0</a></li></ul>`
      setTimeout(() => {
        try {
          expect(document.body.innerHTML).toBe(rendered)
          done()
        } catch(error) {
          done(error)
        } finally {
          databind.destroy()
        }
      }, 10)
  })
  it('render matching templates', (done) => {
    const data = signal({
      foo: 1,
      bar: 'bar'
    })
    const source = `<div data-flow-field="foo">
        <template data-flow-match="1">
          <div data-flow-field="bar"></div>
        </template>
      </div>`
    document.body.innerHTML = source
    const databind = bind({
      container: document.body,
      root: data
    })
    const rendered = `<div data-flow-field=\"foo\">
        <template data-flow-match=\"1\">
          <div data-flow-field=\"bar\"></div>
        </template>
      
          <div data-flow-field=\"bar\">bar</div>
        </div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML.trim()).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 100)
  })
  it('render string to generic div', (done) => {
    const source = `<div data-flow-field="foo"></div`
    document.body.innerHTML = source

    const data = signal({
      foo: "string"
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    const rendered = `<div data-flow-field="foo">string</div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })
  it('render object to generic div', (done) => {
    const source = `<div data-flow-field="foo"></div>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        innerHTML: 'innerHTML',
        id: 'bar',
        className: 'foobar',
        title: 'title'
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    const rendered = `<div data-flow-field="foo" title="title" id="bar" class="foobar">innerHTML</div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })
  it('render object to anchor', (done) => {
    const source = `<a data-flow-field="foo"></a>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        innerHTML: 'innerHTML',
        id: 'bar',
        className: 'foobar',
        title: 'title',
        href: '#somewhere',
        target: '_blank',
        name: 'baz'
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    const rendered = `<a data-flow-field="foo" title="title" id="bar" class="foobar" target="_blank" href="#somewhere" name="baz">innerHTML</a>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })
  it('render object to select', (done) => {
    const source = `<select data-flow-field="foo"></select>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        id: 'bar',
        className: 'foobar',
        options: [
          'foo', 'bar'
        ]
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    const rendered = `<select data-flow-field="foo" id="bar" class="foobar"><option>foo</option><option>bar</option></select>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })
  it('render object to select with key-value options', (done) => {
    const source = `<select data-flow-field="foo"></select>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        id: 'bar',
        className: 'foobar',
        options: {
          foo: 'Foo Foo',
          bar: 'Bar Bar'
        }
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    const rendered = `<select data-flow-field="foo" id="bar" class="foobar"><option value="foo">Foo Foo</option><option value="bar">Bar Bar</option></select>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })

  it('transform data', (done) => {
    const source = `<div data-flow-field="foo" data-flow-transform="setDataFoo"></div>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        innerHTML: 'foobar'
      }
    })
    let receiver, argumentCount
    const databind = bind({
      container: document.body,
      root: data,
      transformers: {
        setDataFoo: function(context, next) {
          receiver = this
          argumentCount = arguments.length
          context.element.dataset.foo = context.value.innerHTML
          next(context)
        }
      }
    })

    const rendered = `<div data-flow-field="foo" data-flow-transform="setDataFoo" data-foo="foobar">foobar</div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        expect(receiver).toBe(databind)
        expect(receiver.app).toBeUndefined()
        expect(argumentCount).toBe(2)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })

  it('render value as list', (done) => {
    const source = `<div data-flow-list="foo">
<template>
  <span data-flow-field="name"></span>
</template>
</div>`
    document.body.innerHTML = source

    const data = signal({
      foo: {
        name: 'foobar'
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })
    const rendered = `<div data-flow-list="foo">
<template>
  <span data-flow-field="name"></span>
</template>

  <span data-flow-field="foo.0.name" data-flow-key="0">foobar</span>
</div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })

  it('render array as field', (done) => {
    const source = `<div data-flow-field="foo.name"></div>`
    document.body.innerHTML = source

    const data = signal({
      foo: [{
        name: 'foobar'
      }]
    })
    const databind = bind({
      container: document.body,
      root: data
    })
    const rendered = `<div data-flow-field="foo.name">foobar</div>`
    setTimeout(() => {
      try {
        expect(document.body.innerHTML).toBe(rendered)
        done()
      } catch(error) {
        done(error)
      } finally {
        databind.destroy()
      }
    }, 10)
  })


  it('does not move already ordered reusable map items', (done) => {
    const source = `<div data-flow-map="people">
<template>
  <span data-flow-field="name"></span>
</template>
</div>`
    document.body.innerHTML = source

    const ada = { name: 'Ada' }
    const grace = { name: 'Grace' }
    const data = signal({
      people: {
        ada,
        grace
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    setTimeout(() => {
      const insertBefore = jest.spyOn(Element.prototype, 'insertBefore')
      try {
        data.people = { ada, grace }
        setTimeout(() => {
          try {
            expect(insertBefore).not.toHaveBeenCalled()
            done()
          } catch(error) {
            done(error)
          } finally {
            insertBefore.mockRestore()
            databind.destroy()
          }
        }, 100)
      } catch(error) {
        insertBefore.mockRestore()
        databind.destroy()
        done(error)
      }
    }, 100)
  })

  it('reuse map item when key changes but value reference stays the same', (done) => {
    const source = `<div data-flow-map="people">
<template>
  <span data-flow-field="name"></span>
</template>
</div>`
    document.body.innerHTML = source

    const ada = { name: 'Ada' }
    const data = signal({
      people: {
        ada
      }
    })
    const databind = bind({
      container: document.body,
      root: data
    })

    setTimeout(() => {
      try {
        const renderedItem = document.querySelector('[data-flow-key="ada"]')
        data.people = { lovelace: ada }
        setTimeout(() => {
          try {
            expect(document.querySelector('[data-flow-key="lovelace"]')).toBe(renderedItem)
            expect(renderedItem.getAttribute('data-flow-field')).toBe('people.lovelace.name')
            expect(renderedItem.innerHTML).toBe('Ada')
            done()
          } catch(error) {
            done(error)
          } finally {
            databind.destroy()
          }
        }, 100)
      } catch(error) {
        databind.destroy()
        done(error)
      }
    }, 100)
  })

})


describe('bind API contract coverage', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    jest.restoreAllMocks()
  })

  it('requires a root signal option', () => {
    expect(() => bind()).toThrow('bind needs at least options.root set')
    expect(() => bind({})).toThrow('bind needs at least options.root set')
  })

  it('supports a custom attribute prefix and bindings added after initialization', async () => {
    document.body.innerHTML = '<main id="app"></main>'
    const container = document.getElementById('app')
    const data = signal({ title: 'Hello', later: 'Later' })
    const databind = bind({ container, root: data, attribute: 'data-bind' })

    try {
      const heading = document.createElement('h1')
      heading.setAttribute('data-bind-field', 'title')
      container.appendChild(heading)

      await wait()
      expect(heading.innerHTML).toBe('Hello')

      data.title = 'Changed'
      await wait()
      expect(heading.innerHTML).toBe('Changed')
    } finally {
      databind.destroy()
    }
  })

  it('warns for unknown transformers and still renders with the normal field renderer', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    document.body.innerHTML = '<div data-flow-field="title" data-flow-transform="does_not_exist"></div>'
    const data = signal({ title: 'Visible' })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.querySelector('div').innerHTML).toBe('Visible')
      expect(warn).toHaveBeenCalledWith(
        '🌊 simplyflow/bind: unknown transformer "does_not_exist". Skipping this transformer.\nhttps://simplyflow.docs.muze.nl/details/bind/unknown-transformer/',
        expect.objectContaining({ cause: document.querySelector('div') })
      )
    } finally {
      databind.destroy()
    }
  })

  it('runs the built-in escape_html and fixed_content transformers by name', async () => {
    document.body.innerHTML = `
      <div id="escaped" data-flow-field="html" data-flow-transform="escape_html"></div>
      <div id="fixed" data-flow-field="html" data-flow-transform="fixed_content">Keep me</div>
    `
    const data = signal({ html: '<strong>A&B</strong>' })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.getElementById('escaped').innerHTML).toBe('&lt;strong&gt;A&amp;B&lt;/strong&gt;')
      expect(document.getElementById('fixed').innerHTML).toBe('Keep me')
    } finally {
      databind.destroy()
    }
  })

  it('removes a disconnected binding when the source changes later', async () => {
    document.body.innerHTML = '<section><p data-flow-field="message"></p></section>'
    const data = signal({ message: 'hello' })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const paragraph = document.querySelector('p')
      expect(paragraph.innerHTML).toBe('hello')
      paragraph.remove()

      data.message = 'goodbye'
      await wait()
      expect(document.querySelector('p')).toBeNull()
      expect(trace('message').every(context => context.element !== paragraph)).toBe(true)
    } finally {
      databind.destroy()
    }
  })

  it('renders :key, :value, :value subpaths and :root bindings inside list templates', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template>
        <li>
          <span class="key" data-flow-field=":key"></span>
          <span class="whole" data-flow-field=":value"></span>
          <span class="name" data-flow-field=":value.name"></span>
          <span class="root" data-flow-field=":root.title"></span>
        </li>
      </template>
    </ul>`
    const first = { name: 'Ada', toString: () => 'Ada object' }
    const data = signal({ title: 'People', items: [first] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const item = document.querySelector('li')
      expect(item.getAttribute('data-flow-key')).toBe('0')
      expect(item.querySelector('.key').innerHTML).toBe('0')
      expect(item.querySelector('.whole').innerHTML).toBe('Ada object')
      expect(item.querySelector('.name').innerHTML).toBe('Ada')
      expect(item.querySelector('.root').innerHTML).toBe('People')
    } finally {
      databind.destroy()
    }
  })

  it('supports empty, not-empty and path based template matching', async () => {
    document.body.innerHTML = `<ol data-flow-list="rows">
      <template data-flow-field="visible" data-flow-match=":empty"><li class="hidden">hidden</li></template>
      <template data-flow-field="visible" data-flow-match=":notempty"><li class="visible"><span data-flow-field="name"></span></li></template>
    </ol>`
    const data = signal({ rows: [ { visible: false, name: 'Ignore' }, { visible: true, name: 'Show' } ] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.querySelectorAll('li')).toHaveLength(2)
      expect(document.querySelector('.hidden').innerHTML).toBe('hidden')
      expect(document.querySelector('.visible span').innerHTML).toBe('Show')
    } finally {
      databind.destroy()
    }
  })

  it('uses an external rel template and data-flow-link mappings', async () => {
    document.body.innerHTML = `
      <template id="card-template">
        <article><h2 data-flow-field="title"></h2><span data-flow-field="label"></span></article>
      </template>
      <div data-flow-field="selection">
        <template rel="card-template" data-flow-link="title=:root.catalog.title; label=:root.selection.label"></template>
      </div>
    `
    const data = signal({ catalog: { title: 'Global title' }, selection: { label: 'Local label' } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.querySelector('article h2').innerHTML).toBe('Global title')
      expect(document.querySelector('article span').innerHTML).toBe('Local label')
    } finally {
      databind.destroy()
    }
  })

  it('throws when a rel template exists only outside the binding container', () => {
    document.body.innerHTML = `<template id="card"><b>Outside</b></template>
      <main><div data-flow-field="value"><template rel="card"></template></div></main>`
    const container = document.querySelector('main')
    expect(() => bind({ container, root: signal({ value: true }) }))
      .toThrow('Could not find template with id card')
  })

  it('does not render an item when no template matches that value', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template data-flow-match="show"><li>show</li></template>
    </ul>`
    const data = signal({ items: ['hide'] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.querySelector('li')).toBeNull()
    } finally {
      databind.destroy()
    }
  })

  it.each(['plain text', '<b>one</b>extra text', '<b>one</b><i>two</i>'])(
    'rejects a bound template with invalid root content (%s)', markup => {
      document.body.innerHTML = `<div data-flow-field="mode"><template>${markup}</template></div>`
      const data = signal({ mode: 'anything' })

      expect(() => bind({ container: document.body, root: data }))
        .toThrow('template must be empty or contain a single root element')
    }
  )

  it('switches and removes field template output when the matching template changes', async () => {
    document.body.innerHTML = `<div data-flow-field="mode">
      <template data-flow-match="a"><p class="a">A</p></template>
      <template data-flow-match="b"><p class="b">B</p></template>
    </div>`
    const data = signal({ mode: 'a' })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const first = document.querySelector('p')
      expect(first.className).toBe('a')

      data.mode = 'b'
      await wait()
      const second = document.querySelector('p')
      expect(second).not.toBe(first)
      expect(second.className).toBe('b')

      data.mode = 'c'
      await wait()
      expect(document.querySelector('p')).toBeNull()
    } finally {
      databind.destroy()
    }
  })

  it('reports invalid list and map declarations without throwing', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    document.body.innerHTML = `
      <ul data-flow-list="items"></ul>
      <div data-flow-map="missing"></div>
      <section data-flow-map="record"></section>
    `
    const data = signal({ items: ['x'], missing: null, record: { a: 1 } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(error).toHaveBeenCalledWith('🌊 simplyflow/bind: No templates found in', document.querySelector('ul'))
      expect(error).toHaveBeenCalledWith('🌊 simplyflow/bind: Value is not an object.', document.querySelector('div'), 'missing', null)
      expect(error).toHaveBeenCalledWith('🌊 simplyflow/bind: No templates found in', document.querySelector('section'))
    } finally {
      databind.destroy()
    }
  })

  it('updates list DOM by inserting, reusing, moving and removing items', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template><li><span data-flow-field="name"></span></li></template>
    </ul>`
    const first = { name: 'First' }
    const second = { name: 'Second' }
    const inserted = { name: 'Inserted' }
    const data = signal({ items: [first, second] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const firstNode = document.querySelector('[data-flow-key="0"]')
      const secondNode = document.querySelector('[data-flow-key="1"]')

      data.items.unshift(inserted)
      await wait()
      expect(document.querySelector('[data-flow-key="1"]')).toBe(firstNode)
      expect(firstNode.querySelector('span').getAttribute('data-flow-field')).toBe('items.1.name')
      expect(document.querySelector('[data-flow-key="2"]')).toBe(secondNode)

      data.items.splice(1, 1)
      await wait()
      expect(firstNode.isConnected).toBe(false)
      expect(document.querySelector('[data-flow-key="1"]')).toBe(secondNode)
      expect(secondNode.querySelector('span').getAttribute('data-flow-field')).toBe('items.1.name')
    } finally {
      databind.destroy()
    }
  })

  it('replaces a list item when the same value matches a different template', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template data-flow-field="kind" data-flow-match="a"><li class="a"><span data-flow-field="name"></span></li></template>
      <template data-flow-field="kind" data-flow-match="b"><li class="b"><span data-flow-field="name"></span></li></template>
    </ul>`
    const item = { kind: 'a', name: 'One' }
    const data = signal({ items: [item] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const firstNode = document.querySelector('li')
      expect(firstNode.className).toBe('a')

      data.items[0].kind = 'b'
      await wait()
      const secondNode = document.querySelector('li')
      expect(secondNode).not.toBe(firstNode)
      expect(secondNode.className).toBe('b')
      expect(secondNode.querySelector('span').innerHTML).toBe('One')
    } finally {
      databind.destroy()
    }
  })

  it('updates map DOM by inserting, moving, reusing, replacing and removing items', async () => {
    document.body.innerHTML = `<div data-flow-map="people">
      <template data-flow-field="kind" data-flow-match="person"><p class="person"><span data-flow-field="name"></span></p></template>
      <template data-flow-field="kind" data-flow-match="team"><p class="team"><span data-flow-field="name"></span></p></template>
    </div>`
    const ada = { kind: 'person', name: 'Ada' }
    const grace = { kind: 'person', name: 'Grace' }
    const linus = { kind: 'person', name: 'Linus' }
    const data = signal({ people: { ada, grace } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const adaNode = document.querySelector('[data-flow-key="ada"]')
      const graceNode = document.querySelector('[data-flow-key="grace"]')

      data.people = { linus, grace, ada }
      await wait()
      expect(document.querySelector('[data-flow-key="linus"] span').innerHTML).toBe('Linus')
      expect(document.querySelector('[data-flow-key="grace"]')).toBe(graceNode)
      expect(document.querySelector('[data-flow-key="ada"]')).toBe(adaNode)
      expect(Array.from(document.querySelectorAll('p')).map(node => node.getAttribute('data-flow-key'))).toEqual(['linus', 'grace', 'ada'])

      data.people.grace.kind = 'team'
      await wait()
      const newGraceNode = document.querySelector('[data-flow-key="grace"]')
      expect(newGraceNode).not.toBe(graceNode)
      expect(newGraceNode.className).toBe('team')

      data.people = { grace }
      await wait()
      expect(adaNode.isConnected).toBe(false)
      expect(document.querySelectorAll('p')).toHaveLength(1)
      expect(document.querySelector('p span').innerHTML).toBe('Grace')
    } finally {
      databind.destroy()
    }
  })

  it('renders inputs, textareas, buttons, select values, media elements and generic custom elements', async () => {
    document.body.innerHTML = `
      <input id="text" data-flow-field="text">
      <input id="emptyText" data-flow-field="missing">
      <input id="check" type="checkbox" value="yes" data-flow-field="checkedValue">
      <input id="radio" type="radio" value="b" data-flow-field="choice">
      <textarea id="textarea" data-flow-field="text"></textarea>
      <button id="button" data-flow-field="button"></button>
      <select id="select" data-flow-field="choice"><option value="a">A</option><option value="b">B</option></select>
      <select id="multi" multiple data-flow-field="choices"><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>
      <select id="configured" data-flow-field="configured"></select>
      <img id="image" data-flow-field="image">
      <iframe id="frame" data-flow-field="frame"></iframe>
      <meta id="meta" data-flow-field="meta">
      <custom-card id="custom" data-flow-field="custom"></custom-card>
    `
    const data = signal({
      text: 'hello',
      checkedValue: 'yes',
      choice: 'b',
      choices: ['a', 'c'],
      button: { value: 'run' },
      configured: {
        id: 'configured-id',
        className: 'configured-class',
        options: [null, { value: 'x' }, { text: 'Why', value: 'y' }],
        selected: 'y'
      },
      image: { title: 'Image title', alt: 'Alt text', src: 'photo.png', id: 'rendered-image' },
      frame: { title: 'Frame title', src: 'frame.html', id: 'rendered-frame' },
      meta: { content: 'description', id: 'rendered-meta' },
      custom: { innerHTML: 'custom body', title: 'custom title', id: 'rendered-custom', className: 'custom-class' }
    })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.getElementById('text').value).toBe('hello')
      expect(document.getElementById('emptyText').value).toBe('')
      expect(document.getElementById('check').checked).toBe(true)
      expect(document.getElementById('radio').checked).toBe(true)
      expect(document.getElementById('textarea').value).toBe('hello')
      expect(document.getElementById('button').value).toBe('run')
      expect(document.getElementById('button').innerHTML).toBe('')
      expect(document.getElementById('select').selectedIndex).toBe(1)
      expect(Array.from(document.getElementById('multi').options).map(option => option.selected)).toEqual([true, false, true])
      expect(Array.from(document.getElementById('configured-id').options).map(option => option.value)).toEqual(['x', 'y'])
      expect(document.getElementById('configured-id').value).toBe('y')
      expect(document.getElementById('configured-id').className).toBe('configured-class')
      expect(document.getElementById('rendered-image').getAttribute('src')).toBe('photo.png')
      expect(document.getElementById('rendered-image').alt).toBe('Alt text')
      expect(document.getElementById('rendered-frame').getAttribute('src')).toBe('frame.html')
      expect(document.getElementById('rendered-meta').getAttribute('content')).toBe('description')
      expect(document.getElementById('rendered-custom').innerHTML).toBe('custom body')
      expect(document.getElementById('rendered-custom').title).toBe('custom title')
    } finally {
      databind.destroy()
    }
  })

  it('keeps an element property empty when bound object properties are null', async () => {
    document.body.innerHTML = '<div data-flow-field="box" title="old"></div>'
    const data = signal({ box: { title: null, innerHTML: null } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const box = document.querySelector('div')
      expect(box.title).toBe('')
      expect(box.innerHTML).toBe('')
    } finally {
      databind.destroy()
    }
  })

  it('updates a string field from DOM changes when two-way binding is enabled', async () => {
    document.body.innerHTML = '<div data-flow-field="message"></div>'
    const data = signal({ message: 'start' })
    const databind = bind({ container: document.body, root: data, twoway: true })

    try {
      await wait()
      const box = document.querySelector('div')
      box.innerHTML = 'edited'
      await wait()
      expect(data.message).toBe('edited')
    } finally {
      databind.destroy()
    }
  })


  it('uses data-flow-edit as an editable field without enabling global two-way binding', async () => {
    document.body.innerHTML = `
      <input id="name" data-flow-edit="name">
      <select id="choice" data-flow-edit="choice"><option value="a">A</option><option value="b">B</option></select>
      <div id="display" data-flow-field="name"></div>
    `
    const data = signal({ name: 'Ada', choice: 'a' })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const input = document.getElementById('name')
      const select = document.getElementById('choice')
      expect(input.value).toBe('Ada')
      expect(select.value).toBe('a')

      input.value = 'Grace'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      select.value = 'b'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await wait()

      expect(data.name).toBe('Grace')
      expect(data.choice).toBe('b')
      expect(document.getElementById('display').innerHTML).toBe('Grace')
    } finally {
      databind.destroy()
    }
  })

  it('rewrites data-flow-edit paths inside list templates', async () => {
    document.body.innerHTML = `<ul data-flow-list="people">
      <template><li><input data-flow-edit="name"><span data-flow-field="name"></span></li></template>
    </ul>`
    const data = signal({ people: [{ name: 'Ada' }] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const input = document.querySelector('input')
      expect(input.getAttribute('data-flow-edit')).toBe('people.0.name')
      expect(input.value).toBe('Ada')

      input.value = 'Grace'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await wait()
      expect(data.people[0].name).toBe('Grace')
      expect(document.querySelector('span').innerHTML).toBe('Grace')
    } finally {
      databind.destroy()
    }
  })

  it('does not rewrite binding attributes inside nested template declarations', async () => {
    document.body.innerHTML = `<div data-flow-list="rows">
      <template>
        <section>
          <template data-flow-field="future.name"><span>future</span></template>
          <span data-flow-field="name"></span>
        </section>
      </template>
    </div>`
    const data = signal({ rows: [{ name: 'Rendered' }] })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      const nestedTemplate = document.querySelector('section template')
      expect(nestedTemplate.getAttribute('data-flow-field')).toBe('future.name')
      expect(document.querySelector('section > span').getAttribute('data-flow-field')).toBe('rows.0.name')
      expect(document.querySelector('section > span').innerHTML).toBe('Rendered')
    } finally {
      databind.destroy()
    }
  })

  it('supports prefix data-flow-link mappings and :root template match paths', async () => {
    document.body.innerHTML = `
      <template id="linked-person"><article><span data-flow-field="person.name"></span></article></template>
      <div data-flow-field="selection">
        <template rel="linked-person" data-flow-link="person=:root.selection"></template>
      </div>
      <div id="root-match" data-flow-field="selection">
        <template data-flow-field=":root.showSelection" data-flow-match="true"><p>shown</p></template>
      </div>
    `
    const data = signal({ showSelection: true, selection: { name: 'Linked Ada' } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.querySelector('article span').getAttribute('data-flow-field')).toBe('selection.name')
      expect(document.querySelector('article span').innerHTML).toBe('Linked Ada')
      expect(document.querySelector('#root-match p').innerHTML).toBe('shown')
    } finally {
      databind.destroy()
    }
  })

  it('updates object fields, missing nested paths and array shorthand paths through two-way binding', async () => {
    document.body.innerHTML = `
      <div id="box" data-flow-field="box"></div>
      <div id="created" data-flow-field="form.items.0.name"></div>
      <div id="arrayName" data-flow-field="people.name"></div>
    `
    const data = signal({
      box: { innerHTML: 'body', title: 'old title' },
      people: [{ name: 'Original' }]
    })
    const databind = bind({ container: document.body, root: data, twoway: true })

    try {
      await wait()
      const box = document.getElementById('box')
      box.title = 'new title'
      box.dispatchEvent(new Event('change'))
      await wait()
      expect(data.box.title).toBe('new title')

      const created = document.getElementById('created')
      created.innerHTML = 'Created name'
      await wait()
      expect(data.form.items[0].name.innerHTML).toBe('Created name')

      const arrayName = document.getElementById('arrayName')
      arrayName.innerHTML = 'Updated array shorthand'
      await wait()
      expect(data.people[0].name).toBe('Updated array shorthand')
    } finally {
      databind.destroy()
    }
  })

  it('rejects two-way writes to :key pseudo paths', () => {
    document.body.innerHTML = '<div data-flow-field="items.0.:key"></div>'
    const data = signal({ items: [{ name: 'first' }] })

    expect(() => bind({ container: document.body, root: data, twoway: true })).toThrow('setting key not yet supported')
  })

  it('updates the source array when a two-way list is reordered in the DOM', async () => {
    document.body.innerHTML = `<ul data-flow-list="items">
      <template><li data-flow-field=":value"></li></template>
    </ul>`
    const data = signal({ items: ['a', 'b', 'c'] })
    const databind = bind({ container: document.body, root: data, twoway: true })

    try {
      await wait()
      const list = document.querySelector('ul')
      const renderedItems = Array.from(list.querySelectorAll('li'))
      list.insertBefore(renderedItems[2], renderedItems[0])
      await wait()
      expect(Array.from(data.items)).toEqual(['c', 'a', 'b'])
    } finally {
      databind.destroy()
    }
  })

  it('supports two-way object-property tracking for anchors, images, iframes and meta elements', async () => {
    document.body.innerHTML = `
      <a id="link" data-flow-field="link"></a>
      <img id="photo" data-flow-field="photo">
      <iframe id="inline" data-flow-field="inline"></iframe>
      <meta id="description" data-flow-field="description">
    `
    const data = signal({
      link: { innerHTML: 'Home', href: '#home', target: '_self' },
      photo: { alt: 'old alt', src: 'old.png' },
      inline: { title: 'old frame', src: 'old.html' },
      description: { content: 'old content' }
    })
    const databind = bind({ container: document.body, root: data, twoway: true })

    try {
      await wait()
      document.getElementById('link').target = '_blank'
      document.getElementById('photo').alt = 'new alt'
      document.getElementById('inline').title = 'new frame'
      document.getElementById('description').content = 'new content'
      await wait()
      expect(data.link.target).toBe('_blank')
      expect(data.photo.alt).toBe('new alt')
      expect(data.inline.title).toBe('new frame')
      expect(data.description.content).toBe('new content')
    } finally {
      databind.destroy()
    }
  })

  it('renders unchecked checkboxes, null select values and object fixed content', async () => {
    document.body.innerHTML = `
      <input id="unchecked" type="checkbox" value="yes" data-flow-field="checkedValue">
      <select id="emptySelect" data-flow-field="emptyChoice"><option value=":empty">Empty</option><option value="x">X</option></select>
      <div id="fixedObject" data-flow-field="content" data-flow-transform="fixed_content">Stable</div>
    `
    const data = signal({ checkedValue: 'no', emptyChoice: null, content: { innerHTML: 'replace me', title: 'title remains allowed' } })
    const databind = bind({ container: document.body, root: data })

    try {
      await wait()
      expect(document.getElementById('unchecked').checked).toBe(false)
      expect(document.getElementById('emptySelect').value).toBe(':empty')
      expect(document.getElementById('fixedObject').innerHTML).toBe('Stable')
      expect(document.getElementById('fixedObject').title).toBe('title remains allowed')
    } finally {
      databind.destroy()
    }
  })

})

describe('bind API oversight fixes', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('tracks a moved field once and preserves its peers on the old path', async () => {
    document.body.innerHTML = `
      <b data-flow-field="firstName"></b>
      <i data-flow-field="firstName"></i>
    `
    const data = signal({ firstName: 'Ada', lastName: 'Lovelace' })
    const binding = bind({ root: data })
    const moved = document.querySelector('b')
    const peer = document.querySelector('i')
    try {
      expect(trace('firstName').map(entry => entry.element)).toEqual([moved, peer])
      moved.setAttribute('data-flow-field', 'lastName')
      binding.rebindListItem(moved)
      await binding.whenIdle()
      expect(trace('firstName').map(entry => entry.element)).toEqual([peer])
      expect(trace('lastName').map(entry => entry.element)).toEqual([moved])

      data.lastName = 'Byron'
      await binding.whenIdle()
      expect(trace('lastName').map(entry => entry.value)).toEqual(['Byron'])
    } finally {
      binding.destroy()
    }
    expect(trace('firstName')).toEqual([])
    expect(trace('lastName')).toEqual([])
  })

  it('releases the recorded path even if the attribute has already changed', () => {
    document.body.innerHTML = '<b data-flow-field="oldPath"></b>'
    const binding = bind({ root: signal({ oldPath: 'before' }) })
    document.querySelector('b').setAttribute('data-flow-field', 'newPath')
    binding.destroy()
    expect(trace('oldPath')).toEqual([])
  })

  it('destroy stops field effects and removes public trace entries', async () => {
    document.body.innerHTML = '<h1 data-flow-field="title"></h1>'
    const data = signal({ title: 'Before' })
    const databind = bind({ container: document.body, root: data })

    await wait()
    const heading = document.querySelector('h1')
    expect(heading.innerHTML).toBe('Before')
    expect(trace('title')).toHaveLength(1)

    data.title = 'After one update'
    await wait()
    expect(heading.innerHTML).toBe('After one update')
    expect(trace('title')).toHaveLength(1)

    databind.destroy()
    expect(trace('title')).toEqual([])

    data.title = 'After destroy'
    await wait()
    expect(heading.innerHTML).toBe('After one update')
  })
})

describe('binding diagnostics', () => {
  it.each([
    [{ id: 'key' }, 'duplicates an earlier key'],
    [{}, 'must be a string or finite number']
  ])('locates the offending list row for %j', (row, reason) => {
    document.body.innerHTML = `<ul data-flow-list="rows" data-flow-list-key="id">
      <template><li></li></template></ul>`
    const root = signal({ rows: [{ id: 'key' }, row] })
    try {
      bind({ root })
      throw new Error('Expected invalid list key')
    } catch (error) {
      expect(error.message).toContain(`🌊 simplyflow/bind: list key "id" at row 2 ${reason}.`)
      expect(error.message).toContain('https://simplyflow.docs.muze.nl/details/bind/list-key/')
      expect(error.cause).toBe(document.querySelector('ul'))
    }
  })

  it('points to the template reference that could not be resolved', () => {
    document.body.innerHTML = '<div data-flow-field="x"><template rel="missing"></template></div>'
    const reference = document.querySelector('template')
    try {
      bind({ root: signal({ x: true }) })
      throw new Error('Expected missing template')
    } catch (error) {
      expect(error.cause).toBe(reference)
      expect(error.message).toContain('https://simplyflow.docs.muze.nl/details/bind/missing-template/')
    }
  })
})
