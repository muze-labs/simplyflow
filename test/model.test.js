import { jest } from '@jest/globals'
import { model, sort, paging, filter, columns, scroll } from '@muze-labs/simplyflow-model'
import { effect, signal, batch, raw, trace, isSignal } from '@muze-labs/simplyflow-state'

const wait = (ms = 80) => new Promise(resolve => setTimeout(resolve, ms))

describe("model", () => {
  // Missing test for when provided modal data object does not contain expected property: 'data'
  // see: https://github.com/muze-labs/simplyflow/blob/main/docs/model.md#setting-the-model-up

  it("contains view.current after initiation", () => {
    // Given - a bit of test data
    const modelConfig = { data: [] };

    // When - the model is created with the testdata
    const testModel = model(modelConfig);

    // Then - expect to have a view with property current
    expect(testModel.view).toHaveProperty("current");
  });

  it("renders with an effect attached", () => {
    // Given - test data and an effect that just passes through the data as is
    function createPassThroughEffect(data) {
      const defaultEffect = effect(() => {
        return data.current.slice();
      });

      return defaultEffect;
    }
    const modelConfig = { data: [] };
    const testModel = model(modelConfig);

    // When - the effect is added
    testModel.addEffect(createPassThroughEffect);

    // Then - the testdata stays intact inside view.current
    expect(testModel.view).toHaveProperty("current");
    expect(testModel.view.current).toStrictEqual([])
  });
});

describe('model API contract coverage', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    jest.restoreAllMocks()
  })

  it('requires options and warns when data is not iterable', () => {
    expect(() => model()).toThrow('no options set')

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const m = model({ data: { id: 1 } })

    expect(m.state.data).toEqual({ id: 1 })
    expect(m.state.options).toEqual({})
    expect(warn).toHaveBeenCalledWith('🌊 simplyflow/model: options.data is not iterable')
  })

  it('keeps provided options and rejects invalid addEffect calls', () => {
    const m = model({ data: [], options: { custom: true } })

    expect(m.state.options.custom).toBe(true)
    expect(() => m.addEffect()).toThrow('addEffect requires an effect function as its parameter')
    expect(() => m.addEffect(() => []))
      .toThrow('addEffect function parameter must return a Signal')
  })

  it('passes the previous view signal into each custom effect', () => {
    const m = model({ data: [1, 2] })

    m.addEffect(function double(data) {
      expect(this).toBe(m)
      return effect(() => data.current.map(value => value * 2))
    })
    m.addEffect(function sum(data) {
      return effect(() => data.current.reduce((total, value) => total + value, 0))
    })

    expect(m.effects).toHaveLength(3)
    expect(m.view.current).toBe(6)
  })

  it('follows replaced source data and stops the pipeline on destroy', () => {
    const m = model({ data: [1] })
    m.state.data = [2]
    expect(m.view.current).toEqual([2])

    const transform = jest.fn(input => input.current.map(value => value * 2))
    try {
      m.addEffect(input => effect(() => transform(input)))
      m.state.data = [3]
      expect(m.view.current).toEqual([6])
      // Apps commonly store the model on their reactive data object.
      const stored = signal({ model: m }).model
      stored.destroy()
      stored.destroy()
      m.state.data = [4]
      expect(transform).toHaveBeenCalledTimes(2)
      expect(m.view.current).toEqual([6])
      expect(() => m.addEffect(() => {})).toThrow('destroyed model')
    } finally {
      m.destroy()
    }
  })

  it('sorts ascending, descending, preserves original order without sortBy, and supports custom sort functions', async () => {
    const rows = [
      { id: 'b', score: 2 },
      { id: 'missing' },
      { id: 'a', score: 1 },
      { id: 'c', score: 2 }
    ]
    const m = model({ data: rows })

    m.addEffect(sort({ sortBy: 'score' }))
    expect(m.view.current.map(row => row.id)).toEqual(['a', 'b', 'c', 'missing'])

    m.state.options.sort.direction = 'desc'
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual(['missing', 'b', 'c', 'a'])

    m.state.options.sort.sortBy = null
    await wait()
    expect(m.view.current).toBe(m.effects[0].current)
    expect(m.view.current.map(row => row.id)).toEqual(['b', 'missing', 'a', 'c'])

    m.state.options.sort.sortBy = 'score'
    m.state.options.sort.sortFn = (a, b) => String(a.id).localeCompare(String(b.id))
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual(['a', 'b', 'c', 'missing'])
  })

  it('filters only when enabled and binds the predicate to the model', async () => {
    const m = model({
      data: [
        { id: 1, group: 'a' },
        { id: 2, group: 'b' },
        { id: 3, group: 'a' }
      ]
    })

    m.addEffect(filter({
      name: 'groupFilter',
      enabled: false,
      expectedGroup: 'a',
      matches(row) {
        return row.group === this.state.options.groupFilter.expectedGroup
      }
    }))

    expect(m.view.current.map(row => row.id)).toEqual([1, 2, 3])

    m.state.options.groupFilter.enabled = true
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual([1, 3])

    m.state.options.groupFilter.expectedGroup = 'b'
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual([2])
  })

  it('reacts when an enabled filter predicate is replaced', async () => {
    const m = model({
      data: [
        { id: 1, score: 1 },
        { id: 2, score: 2 },
        { id: 3, score: 3 }
      ]
    })

    m.addEffect(filter({
      name: 'scoreFilter',
      enabled: true,
      threshold: 2,
      matches(row) {
        return row.score >= this.state.options.scoreFilter.threshold
      }
    }))

    expect(m.view.current.map(row => row.id)).toEqual([2, 3])

    m.state.options.scoreFilter.matches = function matchesBelowThreshold(row) {
      return row.score < this.state.options.scoreFilter.threshold
    }
    await wait()

    expect(m.view.current.map(row => row.id)).toEqual([1])

    m.state.options.scoreFilter.threshold = 3
    await wait()

    expect(m.view.current.map(row => row.id)).toEqual([1, 2])
  })

  it('rejects invalid and duplicate filters', () => {
    expect(() => filter()).toThrow('filter requires options.name to be a string')
    expect(() => filter({ name: 1, matches: () => true })).toThrow('filter requires options.name to be a string')
    expect(() => filter({ name: 'ok' })).toThrow('filter requires options.matches to be a function')

    const m = model({ data: [] })
    const activeFilter = filter({ name: 'same', matches: () => true })
    m.addEffect(activeFilter)

    expect(() => m.addEffect(filter({ name: 'same', matches: () => true })))
      .toThrow('a filter with this name already exists on this model')
  })

  it('pages data from the previous effect and keeps paging state bounded', async () => {
    const m = model({
      data: [
        { id: 1, keep: true },
        { id: 2, keep: false },
        { id: 3, keep: true },
        { id: 4, keep: true },
        { id: 5, keep: false }
      ]
    })

    m.addEffect(filter({ name: 'kept', enabled: true, matches: row => row.keep }))
    m.addEffect(paging({ pageSize: 2, page: 99 }))

    await wait()
    expect(m.state.options.paging.max).toBe(2)
    expect(m.state.options.paging.page).toBe(2)
    expect(m.view.current.map(row => row.id)).toEqual([4])

    m.state.options.paging.pageSize = 0
    m.state.options.paging.page = -5
    await wait()
    expect(m.state.options.paging.pageSize).toBe(20)
    expect(m.state.options.paging.page).toBe(1)
    expect(m.view.current.map(row => row.id)).toEqual([1, 3, 4])
  })

  it('projects columns, fills missing values with null, and reacts to visible changes', async () => {
    const m = model({
      data: [
        { id: 1, name: 'Ada', internal: 'x' },
        { id: 2, internal: 'y' }
      ]
    })

    m.addEffect(columns({
      id: {},
      name: {},
      internal: { visible: false },
      missing: {}
    }))

    expect(m.view.current).toEqual([
      { id: 1, name: 'Ada', missing: null },
      { id: 2, name: null, missing: null }
    ])

    m.state.options.columns.internal.visible = true
    m.state.options.columns.name.visible = false
    await wait()

    expect(m.view.current).toEqual([
      { id: 1, internal: 'x', missing: null },
      { id: 2, internal: 'y', missing: null }
    ])
  })

  it('keeps projected row identity stable when column visibility changes', async () => {
    const m = model({
      data: [
        { id: 1, name: 'Ada', internal: 'x' },
        { id: 2, name: 'Grace', internal: 'y' }
      ]
    })

    m.addEffect(columns({
      id: {},
      name: {},
      internal: { visible: false }
    }))

    const firstProjection = m.view.current[0]
    const secondProjection = m.view.current[1]

    m.state.options.columns.internal.visible = true
    await wait()

    expect(m.view.current[0]).toBe(firstProjection)
    expect(m.view.current[1]).toBe(secondProjection)
    expect(m.view.current).toEqual([
      { id: 1, name: 'Ada', internal: 'x' },
      { id: 2, name: 'Grace', internal: 'y' }
    ])

    m.state.options.columns.name.visible = false
    await wait()

    expect(m.view.current[0]).toBe(firstProjection)
    expect(m.view.current[1]).toBe(secondProjection)
    expect(m.view.current).toEqual([
      { id: 1, internal: 'x' },
      { id: 2, internal: 'y' }
    ])
  })

  it('rejects invalid column configurations', () => {
    expect(() => columns()).toThrow('columns requires options to be an object with at least one property')
    expect(() => columns(null)).toThrow('columns requires options to be an object with at least one property')
    expect(() => columns({})).toThrow('columns requires options to be an object with at least one property')
  })

  it('renders a virtual-scroll slice, updates offset from scroll position, and sizes the scrollbar', async () => {
    const container = document.createElement('div')
    const scrollbar = document.createElement('div')
    scrollbar.setAttribute('data-flow-scrollbar', '')
    container.appendChild(scrollbar)
    document.body.appendChild(container)
    Object.defineProperty(container, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ height: 52 })
    })

    const m = model({ data: [1, 2, 3, 4, 5] })
    m.addEffect(scroll({ container, rowHeight: 26, itemsPerRow: 1 }))

    expect(m.state.options.scroll.rowCount).toBe(2)
    expect(m.view.current).toEqual([1, 2])
    expect(scrollbar.style.height).toBe('130px')

    container.scrollTop = 52
    container.dispatchEvent(new Event('scroll'))
    await wait()

    expect(m.state.options.scroll.offset).toBe(2)
    expect(m.view.current).toEqual([3, 4])

    container.scrollTop = 999
    container.dispatchEvent(new Event('scroll'))
    await wait()

    expect(m.view.current).toEqual([4, 5])

    m.state.data.push(6)
    await wait()
    expect(scrollbar.style.height).toBe('156px')
  })

  it('can use an explicit scrollbar without a scroll container', () => {
    const scrollbar = document.createElement('div')
    const m = model({ data: [1, 2, 3] })

    m.addEffect(scroll({ scrollbar, rowCount: 2, rowHeight: 10 }))

    expect(m.view.current).toEqual([1, 2])
    expect(scrollbar.style.height).toBe('30px')
  })
})

describe('virtual-scroll range boundaries', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.clearAllTimers()
    jest.useRealTimers()
  })

  it.each([
    [0, 25],
    [1, 25],
    [15, 14],
    [15, 15],
    [15, 16],
    [15, 25],
    [15, 30]
  ])('renders the first rows for %i records in a viewport holding %i rows', (count, capacity) => {
    const rows = Array.from({ length: count }, (_, index) => index + 1)
    const container = document.createElement('div')
    container.getBoundingClientRect = () => ({ height: capacity * 26 })
    const m = model({ data: rows })

    m.addEffect(scroll({ container, rowHeight: 26 }))

    expect(m.state.options.scroll.rowCount).toBe(capacity)
    expect(m.state.options.scroll.data).toEqual(rows)
    expect(m.view.current).toEqual(rows.slice(0, capacity))
  })

  it('renders a short list with an explicit row count and no container', () => {
    const rows = Array.from({ length: 15 }, (_, index) => index + 1)
    const m = model({ data: rows })

    m.addEffect(scroll({ rowCount: 25 }))

    expect(m.view.current).toEqual(rows)
  })

  it('keeps all rows when the viewport grows beyond the list length', () => {
    const rows = Array.from({ length: 15 }, (_, index) => index + 1)
    const container = document.createElement('div')
    let capacity = 15
    container.getBoundingClientRect = () => ({ height: capacity * 26 })
    const m = model({ data: rows })
    m.addEffect(scroll({ container, rowHeight: 26 }))
    expect(m.view.current).toEqual(rows)

    capacity = 25
    // Resize handling is supplied by the caller, as in the dashboard's observer.
    m.state.options.scroll.rowCount = capacity
    jest.advanceTimersByTime(100)

    expect(m.view.current).toEqual(rows)

    capacity = 10
    m.state.options.scroll.rowCount = capacity
    jest.advanceTimersByTime(100)

    expect(m.view.current).toEqual(rows.slice(0, 10))
  })

  it.each([false, true])('renders every filtered row while scrolled, with column projection: %s', (projectColumns) => {
    const rows = Array.from({ length: 40 }, (_, index) => ({ id: index + 1 }))
    const scrollbar = document.createElement('div')
    const m = model({ data: rows })
    m.addEffect(filter({
      name: 'selected',
      enabled: false,
      limit: 15,
      matches(row) {
        return row.id <= this.state.options.selected.limit
      }
    }))
    m.addEffect(sort({ sortBy: 'id' }))
    if (projectColumns) {
      m.addEffect(columns({ id: {} }))
    }
    m.addEffect(scroll({ scrollbar, rowCount: 25, offset: 15, rowHeight: 26 }))
    expect(m.view.current).toEqual(rows.slice(15))

    m.state.options.selected.enabled = true
    jest.advanceTimersByTime(250)

    expect(m.view.current).toEqual(rows.slice(0, 15))
    expect(scrollbar.style.height).toBe('390px')

    m.state.options.selected.limit = 0
    jest.advanceTimersByTime(250)

    expect(m.view.current).toEqual([])
    expect(scrollbar.style.height).toBe('0px')

    m.state.options.selected.enabled = false
    jest.advanceTimersByTime(250)

    expect(m.view.current).toEqual(rows.slice(15))
    expect(scrollbar.style.height).toBe('1040px')
  })
})

describe('model API oversight fixes', () => {
  it('honors the documented sortDirection option and tracks later sortDirection changes', async () => {
    const m = model({
      data: [
        { id: 1, score: 10 },
        { id: 2, score: 30 },
        { id: 3, score: 20 }
      ]
    })

    m.addEffect(sort({ sortBy: 'score', sortDirection: 'desc' }))
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual([2, 3, 1])

    m.state.options.sort.sortDirection = 'asc'
    await wait()
    expect(m.view.current.map(row => row.id)).toEqual([1, 3, 2])
  })

  it('calls custom sort functions with the model as this and reacts when sortFn is replaced', async () => {
    const m = model({
      data: [
        { id: 1, score: 10 },
        { id: 2, score: 30 },
        { id: 3, score: 20 }
      ]
    })

    m.addEffect(sort({
      sortBy: 'score',
      sortDirection: 'asc',
      sortFn(a, b) {
        return a[this.state.options.sort.sortBy] - b[this.state.options.sort.sortBy]
      }
    }))

    await wait()
    expect(m.view.current.map(row => row.id)).toEqual([1, 3, 2])

    m.state.options.sort.sortFn = function descending(a, b) {
      return b[this.state.options.sort.sortBy] - a[this.state.options.sort.sortBy]
    }
    await wait()

    expect(m.view.current.map(row => row.id)).toEqual([2, 3, 1])
  })

  it('accepts the documented columns({ columns: ... }) option shape', async () => {
    const m = model({
      data: [
        { id: 1, name: 'Ada', internal: 'x' }
      ]
    })

    m.addEffect(columns({
      columns: {
        id: {},
        name: {},
        internal: { visible: false }
      }
    }))

    await wait()

    expect(m.view.current).toEqual([
      { id: 1, name: 'Ada' }
    ])
  })
})

describe('collection tracking and virtual rows', () => {
  it('sorts raw collections again on revision or replacement', async () => {
    const data = [{value:2}, {value:1}]
    const m = model({data})
    m.addEffect(sort({sortBy:'value', track:'collection'}))
    expect(m.view.current[0].value).toBe(1)
    data[0].value = 0
    m.state.options.sort.revision++
    await wait()
    expect(m.view.current[0].value).toBe(0)
    m.state.data = [{value:10}, {value:4}]
    await wait()
    expect(m.view.current[0].value).toBe(4)
    m.destroy()
  })

  it('updates a default sort on a field edit', async () => {
    const m = model({data:[{value:3},{value:1}]})
    m.addEffect(sort({sortBy:'value'}))
    m.state.data[0].value = 0
    await wait()
    expect(m.view.current[0].value).toBe(0)
    m.destroy()
  })

  it('filters a collection again on revision', async () => {
    const data = [{on:true},{on:false}]
    const m = model({data})
    m.addEffect(filter({name:'shown', enabled:true, track:'collection', matches:row=>row.on}))
    data[0].on = false
    m.state.options.shown.revision++
    await wait()
    expect(m.view.current).toHaveLength(0)
    m.destroy()
  })

  it('keeps object identity and column order when a middle key returns', () => {
    const m = model({data:[{a:1,b:2,c:3}]})
    m.addEffect(columns({a:{},b:{},c:{}}, {sync:true}))
    const row = m.view.current[0]
    m.state.options.columns.b.visible = false
    expect(Object.keys(row)).toEqual(['a','c'])
    m.state.options.columns.b.visible = true
    expect(m.view.current[0]).toBe(row)
    expect(Object.keys(row)).toEqual(['a','b','c'])
    m.destroy()
  })

  it('counts visual rows, includes a partial final row and supports an empty list', () => {
    const scrollbar = document.createElement('div')
    const m = model({data:Array.from({length:13}, (_,i)=>i)})
    m.addEffect(scroll({rowHeight:26, itemsPerRow:3, rowCount:2, offset:1, scrollbar}))
    expect(m.view.current).toEqual([3,4,5,6,7,8])
    expect(scrollbar.style.height).toBe('130px')
    m.state.options.scroll.offset = 99
    expect(m.view.current).toEqual([9,10,11,12])
    m.state.data = []
    expect(m.view.current).toEqual([])
    expect(scrollbar.style.height).toBe('0px')
    m.destroy()
  })

  it('observes resize, coalesces scroll and disposes pending work', () => {
    const port = document.createElement('div')
    const remove = jest.spyOn(port, 'removeEventListener')
    const old = window.ResizeObserver
    const disconnect = jest.fn()
    let resize
    window.ResizeObserver = class {
      constructor(fn) {resize = fn}
      observe() {}
      disconnect() {disconnect()}
    }
    const raf = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)
    const cancel = jest.spyOn(window, 'cancelAnimationFrame')
    const m = model({data:[1,2,3,4,5]})
    try {
      let height = 52
      port.getBoundingClientRect = () => ({height})
      m.addEffect(scroll({container:port,rowHeight:26}))
      height = 78
      resize()
      resize()
      expect(raf).toHaveBeenCalledTimes(1)
      raf.mock.calls[0][0]()
      expect(m.view.current).toEqual([1,2,3])
      port.dispatchEvent(new Event('scroll'))
      m.destroy()
      expect(cancel).toHaveBeenCalledWith(42)
      expect(disconnect).toHaveBeenCalledTimes(1)
      expect(remove).toHaveBeenCalledWith('scroll', expect.any(Function))
    } finally {
      m.destroy()
      window.ResizeObserver = old
      jest.restoreAllMocks()
    }
  })
})

describe('automatic row tracking', () => {
  it('indexes the current sort key without subscribing to each field', async () => {
    const m = model({data: [{title:'B', year:1}, {title:'A', year:2}]})
    m.addEffect(sort({sortBy:'title'}))
    const row = m.state.data[0]
    const first = m.view.current
    expect(trace(row, 'title')).toHaveLength(0)
    row.year = 3
    await wait()
    expect(m.view.current).toBe(first)
    row.title = '0'
    await wait()
    expect(m.view.current[0]).toBe(row)
    m.state.options.sort.sortBy = 'year'
    await wait()
    const byYear = m.view.current
    expect(byYear[1]).toBe(row)
    row.title = 'Z'
    await wait()
    expect(m.view.current).toBe(byYear)
    row.year = 0
    await wait()
    expect(m.view.current[0]).toBe(row)
    m.destroy()
  })

  it('avoids proxy reads in a default sort following a reactive filter', async () => {
    const m = model({data:[{v:2, on:true}, {v:1, on:true}]})
    m.addEffect(filter({name:'visible', enabled:true, matches:r=>r.on}))
    const filtered = m.view
    m.addEffect(sort({sortBy:'v'}))
    const row = m.state.data[0]
    expect(trace(row, 'v')).toHaveLength(0)
    expect(filtered.current[0]).toBe(row)
    row.v = 0
    await wait()
    expect(m.view.current[0]).toBe(row)
    m.destroy()
  })

  it('updates membership on replacement, splice, truncation and array replacement', async () => {
    const m = model({data:[{v:1}, {v:2}]})
    m.addEffect(sort({sortBy:'v'}))
    const old = m.state.data[0]
    m.state.data[0] = {v:3}
    await wait()
    const replaced = m.view.current
    expect(replaced.map(r=>r.v)).toEqual([2,3])
    old.v = 8
    await wait()
    expect(m.view.current).toBe(replaced)
    batch(() => {
      m.state.data.splice(0, 1, {v:5}, {v:4})
      m.state.data.length = 2
    })
    await wait()
    expect(m.view.current.map(r=>r.v)).toEqual([4,5])
    const removed = m.state.data[0]
    m.state.data = [{v:3}, {v:7}]
    await wait()
    const fresh = m.view.current
    removed.v = 12
    await wait()
    expect(m.view.current).toBe(fresh)
    m.state.data[1].v = 1
    await wait()
    expect(m.view.current.map(r=>r.v)).toEqual([1,3])
    m.destroy()
  })

  it('keeps ordinary reads for undeclared nested callbacks and explicit field mode', async () => {
    const m = model({data:[{info:{score:1}}, {info:{score:2}}]})
    m.addEffect(filter({name:'shown', enabled:true, fields:['info'], matches:r=>r.info.score>0}))
    m.addEffect(sort({sortBy:'info', sortFn:(a,b)=>a.info.score-b.info.score}))
    const row = m.state.data[0]
    row.info.score = 3
    await wait()
    expect(m.view.current[1]).toBe(row)
    row.info.score = 0
    await wait(140)
    expect(m.view.current).toHaveLength(1)
    m.destroy()

    const manual = model({data:[{v:1},{v:2}]})
    manual.addEffect(sort({sortBy:'v', track:'field'}))
    expect(trace(manual.state.data[0], 'v')).toHaveLength(1)
    manual.destroy()
  })

  it('indexes declared custom comparisons and filters and observes option changes', async () => {
    const data = [{year:2021, available:true}, {year:2023, available:true}]
    const m = model({data})
    const matches = jest.fn(r=>r.available && r.year>=2020)
    m.addEffect(filter({name:'shown', enabled:true, track:'indexed', fields:['available','year'], matches}))
    m.addEffect(sort({sortBy:'newest', track:'indexed', fields:['year'], sortFn:(a,b)=>b.year-a.year}))
    expect(isSignal(matches.mock.calls[0][0])).toBe(false)
    expect(raw(m.view.current[0])).toBe(data[1])
    const row = m.state.data[0]
    row.title = 'new title'
    await wait()
    expect(matches).toHaveBeenCalledTimes(2)
    row.year = 2025
    await wait(140)
    expect(m.view.current[0]).toBe(row)
    delete row.available
    await wait(140)
    expect(m.view.current).toHaveLength(1)
    m.state.options.shown.enabled = false
    await wait(140)
    expect(m.view.current).toHaveLength(2)
    const calls = matches.mock.calls.length
    row.available = true
    await wait()
    expect(matches).toHaveBeenCalledTimes(calls)
    m.destroy()
  })
})
