import { jest } from '@jest/globals'
import { app } from '@muze-labs/simplyflow-app'
import { commands } from '@muze-labs/simplyflow-app/command'

beforeEach(() => {
  document.body.innerHTML = ''
  jest.restoreAllMocks()
})

afterEach(() => {
  document.body.innerHTML = ''
  jest.restoreAllMocks()
})

describe('command API', () => {
  it('calls button commands with the app as this and prevents default unless true is returned', () => {
    document.body.innerHTML = `<div id="app"><button data-simply-command="save" data-simply-value="42">Save</button></div>`
    const container = document.getElementById('app')
    const calls = []
    const testApp = { container, marker: 'app' }
    commands({
      app: testApp,
      commands: {
        save(source, value, event) {
          calls.push({ thisValue: this, source, value, event })
        }
      }
    })

    const evt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    const result = container.querySelector('button').dispatchEvent(evt)

    expect(result).toBe(false)
    expect(evt.defaultPrevented).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0].thisValue).toBe(testApp)
    expect(calls[0].source).toBe(container.querySelector('button'))
    expect(calls[0].value).toBe('42')
    expect(calls[0].event).toBe(evt)
  })

  it('keeps custom command handlers local to the app that registered them', () => {
    const button = '<button data-simply-command="record" value="default">Record</button>'
    document.body.innerHTML = `<main>${button}</main><aside>${button}</aside>`
    const first = app({ container: document.querySelector('main') })
    const second = app({ container: document.querySelector('aside') })
    const values = []
    first.commands.record = (_, value) => values.push(['first', value])
    second.commands.record = (_, value) => values.push(['second', value])
    try {
      first.commands.prependHandler({
        match: '[data-simply-command="record"]',
        check: (_, event) => event.type === 'click',
        get: () => 'custom'
      })
      first.container.querySelector('button').click()
      second.container.querySelector('button').click()
      first.destroy()
      second.container.querySelector('button').click()
      expect(values).toEqual([
        ['first', 'custom'], ['second', 'default'], ['second', 'default']
      ])
    } finally {
      if (!first.destroyed) {
        first.destroy()
      }
      second.destroy()
    }
  })

  it('lets commands opt into normal browser behavior by returning true', () => {
    document.body.innerHTML = `<div id="app"><button data-simply-command="continue">Go</button></div>`
    const container = document.getElementById('app')
    commands({
      app: { container },
      commands: {
        continue() {
          return true
        }
      }
    })

    const evt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    expect(container.querySelector('button').dispatchEvent(evt)).toBe(true)
    expect(evt.defaultPrevented).toBe(false)
  })

  it('handles input change events and immediate input events', () => {
    document.body.innerHTML = `
      <div id="app">
        <input data-simply-command="changed" value="first">
        <input data-simply-command="typed" data-simply-immediate="true" value="second">
      </div>`
    const container = document.getElementById('app')
    const values = []
    commands({
      app: { container },
      commands: {
        changed(source, value) { values.push(['changed', value]) },
        typed(source, value) { values.push(['typed', value]) }
      }
    })

    container.querySelector('[data-simply-command="changed"]').dispatchEvent(new Event('input', { bubbles: true, cancelable: true }))
    container.querySelector('[data-simply-command="changed"]').dispatchEvent(new Event('change', { bubbles: true, cancelable: true }))
    container.querySelector('[data-simply-command="typed"]').dispatchEvent(new Event('input', { bubbles: true, cancelable: true }))

    expect(values).toEqual([
      ['changed', 'first'],
      ['typed', 'second']
    ])
  })

  it('returns all selected values for multiple select commands', () => {
    document.body.innerHTML = `
      <div id="app">
        <select data-simply-command="choose" multiple>
          <option value="a" selected>A</option>
          <option value="b">B</option>
          <option value="c" selected>C</option>
        </select>
      </div>`
    const container = document.getElementById('app')
    let selected
    commands({
      app: { container },
      commands: {
        choose(source, value) { selected = value }
      }
    })

    container.querySelector('select').dispatchEvent(new Event('change', { bubbles: true, cancelable: true }))
    expect(selected).toEqual(['a', 'c'])
  })

  it('serializes form fields and repeated names', () => {
    document.body.innerHTML = `
      <div id="app">
        <form data-simply-command="submitForm">
          <input name="title" value="Hello">
          <input name="tag" value="a">
          <input name="tag" value="b">
        </form>
      </div>`
    const container = document.getElementById('app')
    let submitted
    commands({
      app: { container },
      commands: {
        submitForm(source, value) { submitted = value }
      }
    })

    container.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(submitted).toEqual({ title: 'Hello', tag: ['a', 'b'] })
  })

  it('supports command.call() and custom handlers', () => {
    document.body.innerHTML = `<div id="app"><span data-special-command="mark" data-value="custom"></span></div>`
    const container = document.getElementById('app')
    const calls = []
    const handlers = []
    const commandApi = commands({
      app: { container },
      commands: {
        mark(source, value, event) {
          calls.push({ value, event })
        }
      },
      handlers
    })

    commandApi.appendHandler({
      match: '[data-special-command]',
      check: (el, evt) => evt.type === 'click',
      get: el => el.dataset.value
    })
    commandApi.prependHandler({
      match: '[data-never]',
      check: () => false,
      get: () => 'never'
    })

    expect(handlers.map(handler => handler.match)).toEqual(['[data-never]', '[data-special-command]'])

    const special = container.querySelector('[data-special-command]')
    special.dataset.simplyCommand = special.dataset.specialCommand
    special.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    const manualEvent = new Event('manual')
    commandApi.call('mark', special, 'manual', manualEvent)

    expect(calls).toEqual([
      { value: 'custom', event: expect.any(MouseEvent) },
      { value: 'manual', event: manualEvent }
    ])
  })


  it('warns once for unknown commands without a useful suggestion', () => {
    document.body.innerHTML = `<div id="app"><button data-simply-command="loadRemoteContacts">Load</button></div>`
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const container = document.getElementById('app')
    commands({
      app: { container },
      commands: {
        save() {}
      }
    })

    const button = container.querySelector('button')
    expect(() => button.click()).not.toThrow()
    expect(() => button.click()).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('🌊 simplyflow/command: unknown command "loadRemoteContacts"\nhttps://simplyflow.docs.muze.nl/details/command/unknown-command/', { cause: button })
  })

  it('warns once for unknown commands and suggests close command names', () => {
    document.body.innerHTML = `<div id="app"><button data-simply-command="svae">Save</button></div>`
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const container = document.getElementById('app')
    commands({
      app: { container },
      commands: {
        save() {}
      }
    })

    const button = container.querySelector('button')
    expect(() => button.click()).not.toThrow()
    expect(() => button.click()).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('🌊 simplyflow/command: unknown command "svae". Did you mean "save"?\nhttps://simplyflow.docs.muze.nl/details/command/unknown-command/', { cause: button })
  })
})

