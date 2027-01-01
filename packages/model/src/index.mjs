import * as state from '@muze-labs/simplyflow-state'
import { signal, isSignal, raw, throttledEffect, batch, effect, destroy } from '@muze-labs/simplyflow-state'

const destroyedModels = new WeakSet()
const cleanups = new WeakMap()

/**
 * This class implements a pluggable data model, where you can
 * add effects that are run only when either an option for that
 * effect changes, or when an effect earlier in the chain of
 * effects changes.
 */
class SimplyFlowModel {

	/**
	 * Creates a new datamodel, with a state property that contains
	 * all the data passed to this constructor
	 * @param state	Object with all the data for this model
	 * @throws Error if state is not set
	 */
	constructor(state) {
		if (!state) {
			throw new Error('🌊 simplyflow/model: no options set')
		}
		if (state.data==null || typeof state.data[Symbol.iterator] !== 'function') {
			console.warn('🌊 simplyflow/model: options.data is not iterable')
		}
		this.state = signal(state)
		if (!this.state.options) {
			this.state.options = {}
		}
		this.view = effect(() => this.state.data)
		this.effects = [this.view]
	}

	/**
	 * Adds an effect to run whenever a signal it depends on
	 * changes. this.state is the usual signal.
	 * The `fn` function param is not itself an effect, but must return
	 * and effect function. `fn` takes one param, which is the data signal.
	 * This signal will always have at least a `current` property.
	 * The result of the effect function is pushed on to the this.effects
	 * list. And the last effect added is set as this.view
	 */
	addEffect(fn) {
		if (destroyedModels.has(raw(this))) {
			throw new Error('🌊 simplyflow/model: cannot add an effect to a destroyed model')
		}
		if (!fn || typeof fn !=='function') {
			throw new Error('🌊 simplyflow/model: addEffect requires an effect function as its parameter', { cause: fn })
		}
		const dataSignal = this.effects[this.effects.length-1]
		const connectedSignal = fn.call(this, dataSignal)
		if (!isSignal(connectedSignal)) {
			throw new Error('🌊 simplyflow/model: addEffect function parameter must return a Signal', { cause: fn })
		}
		this.view = connectedSignal
		this.effects.push(this.view)
	}

	destroy() {
		if (destroyedModels.has(raw(this))) {
			return
		}
		destroyedModels.add(raw(this))
		for (const cleanup of cleanups.get(raw(this)) || []) cleanup()
		cleanups.delete(raw(this))
		for (const output of this.effects.toReversed()) {
			destroy(output)
		}
	}
}

export function model(options) {
	return new SimplyFlowModel(options)
}

// Only the built-in comparator has a known read set. Custom callbacks
// retain ordinary signal reads unless the caller declares all their fields.
function inputRows(data, options, sortKey) {
	const rows = data.current
	const mode = options.track
	if (mode === 'collection') {
		void options.revision
		return raw(rows)
	}
	// Older state packages still support the ordinary proxy path.
	if (mode === 'field' || !state.trackRows) return rows

	if (sortKey !== undefined) return state.trackRows(rows, [sortKey])
	// Filter options are open-ended. Existing callbacks may already use
	// an option called fields for their own purposes.
	if (mode !== 'indexed') return rows
	const fields = options.fields
	if (!Array.isArray(fields) || !fields.length) return rows
	return state.trackRows(rows, fields)
}

function comparator(key, direction) {
	const sign = direction === 'asc' ? 1 : -1
	return (a, b) => {
		const x = a?.[key], y = b?.[key]
		if (x === y) return 0
		if (x === undefined || x > y) return sign
		if (y === undefined || x < y) return -sign
		return 0
	}
}

/**
 * Returns a function for model.addEffect that sorts the input data
 * 
 * Options:
 * - direction (string) default 'asc' - change to 'desc' to sort in descending order
 * - sortBy (string) (optional) - used by the default sorting function to select the property to sort on
 * - Built-in sorts automatically index sortBy. For custom sortFn, supply
 *   track: 'indexed' and fields with all top-level keys.
 * - track: 'field' forces ordinary proxy reads.
 * - track: 'collection' reads raw rows. Replace the array or increment
 *   state.options.sort.revision after changing records in place.
 * - sortFn (function) (required - set by default) - the sort function to use
 */
export function sort(options={}) {
	return function(data) {
		// initialize the sort options, only gets called once
		const defaultSort = (a, b) => {
			const sort = this.state.options.sort
			return sort.sortBy ? comparator(sort.sortBy, sort.sortDirection || sort.direction)(a, b) : 0
		}
		this.state.options.sort = {
			direction: 'asc', sortBy: null, sortFn: defaultSort, revision: 0, ...options
		}
		// then return the effect, which is called when
		// either the data or the sort options change
		return throttledEffect(() => {
			const sort = this.state.options.sort
			const direction = sort?.sortDirection || sort?.direction
			if (sort?.sortBy && direction) {
				// Read through the signal proxy so replacing `.sortFn` is tracked,
				// then call the raw comparator with the model as `this`.
				const trackedSortFn = sort.sortFn
				const sortFn = raw(sort).sortFn || trackedSortFn
				const compare = sortFn === defaultSort
					? comparator(sort.sortBy, direction)
					: (a, b) => sortFn.call(this, a, b)
				const key = sortFn === defaultSort ? sort.sortBy : undefined
				return inputRows(data, sort, key).toSorted(compare)
			}
			return data.current
		}, 50)
	}
}

/**
 * Returns a function for model.addEffect that implements paging
 * for the input data. It will return a slice of the data matching
 * the page and pageSize options.
 * 
 * Options:
 * - page (int) default 1 - which page to show, starts at 1
 * - pageSize (int) default 20 - how many items in a single page
 * - max (int) (calculated) - how many pages in total
 */
export function paging(options={}) {
	return function(data) {
		// initialize the paging options
		this.state.options.paging = Object.assign({
			page: 1,
			pageSize: 20,
			max: 1
		}, options)
		return throttledEffect(() => {
			return batch(() => {
				const paging = this.state.options.paging
				if (!paging.pageSize) {
					paging.pageSize = 20
				}
				paging.max = Math.ceil(data.current.length / paging.pageSize)
				paging.page = Math.max(1, Math.min(paging.max, paging.page))

				const start = (paging.page-1) * paging.pageSize
				const end = start + paging.pageSize
				return data.current.slice(start, end)
			})
		}, 50)
	}
}

/**
 * Returns a function for model.addEffect that filters rows from the data,
 * using a custom filter function `options.matches`
 * 
 * Options:
 * - name (string) (required) - the name of this filter, must be unique
 * - matches (function) (required) - the filter function to apply to the data
 * - track: 'indexed' with fields listing all top-level keys read by matches.
 *   Omit it or use track: 'field' to track callback reads.
 * - track: 'collection' uses the same revision convention as sort
 * - enabled (bool) (required) - filter is applied only when enabled is set to true
 */
export function filter(options) {
	if (!options?.name || typeof options.name!=='string') {
		throw new Error('🌊 simplyflow/model: filter requires options.name to be a string')
	}
	if (!options.matches || typeof options.matches!=='function') {
		throw new Error('🌊 simplyflow/model: filter requires options.matches to be a function')
	}
	return function(data) {
		if (this.state.options[options.name]) {
			throw new Error('🌊 simplyflow/model: a filter with this name already exists on this model')
		}
		this.state.options[options.name] = options.track === 'collection' ? {revision: 0, ...options} : options
		return throttledEffect(() => {
			const filterOptions = this.state.options[options.name]
			if (filterOptions.enabled) {
				// Read through the signal proxy so replacing `.matches` is tracked
				// as a dependency of this effect. The proxied function may already
				// be bound to the options object, so call the raw function explicitly
				// with the model as `this`.
				const trackedMatches = filterOptions.matches
				const matches = raw(filterOptions).matches || trackedMatches
				return inputRows(data, filterOptions).filter(row => matches.call(this, row))
			}
			return data.current
		}, 50)
	}
}

/**
 * Returns a function for model.addEffect that filters the data to only contain
 * visible columns (properties). Automatically runs again if any column
 * visible property changes.
 * 
 * Options:
 * - columns (object) (required) - an object with properties describing each column. Each 
 * property must be an object with an optional `visible` property. Columns are visible by
 * default; set `visible` to false to filter the property out.
 */
export function columns(options={}, {sync = false} = {}) {
	const columnOptions = options?.columns && typeof options.columns === 'object'
		? options.columns
		: options
	if (!columnOptions
		|| typeof columnOptions!=='object'
		|| Object.keys(columnOptions).length===0) {
		throw new Error('🌊 simplyflow/model: columns requires options to be an object with at least one property')
	}
	return function(data) {
		this.state.options.columns = columnOptions
		const projections = new WeakMap()
		const project = () => {
			const visibleKeys = []
			const columns = this.state.options.columns

			for (let key of Object.keys(columns)) {
				if (columns[key]?.visible !== false) {
					visibleKeys.push(key)
				}
			}

			return data.current.map(input => {
				const source = raw(input)
				let result = source && typeof source === 'object'
					? projections.get(source)
					: null
				if (!result) {
					result = {}
					if (source && typeof source === 'object') {
						projections.set(source, result)
					}
				}

				// Reinsert changed keys in schema order without replacing the object.
				const keys = Object.keys(result)
				if (keys.some((key, i) => key !== visibleKeys[i])) {
					for (const key of keys) delete result[key]
				}
				for (let key of visibleKeys) {
					const value = input?.[key] ?? null
					if (result[key] !== value) {
						result[key] = value
					}
				}
				return result
			})
		}
		return sync ? effect(project) : throttledEffect(project, 50)
	}
}

/**
 * Return a window of data. Offset and rowCount count visual rows, each
 * containing itemsPerRow consecutive records. The final row can be partial.
 * Pass a container for uniform-height lists, or supply offset and rowCount
 * directly when a renderer measures rows. Explicit updates are synchronous.
 */
export function scroll(options = {}) {
	return function(data) {
		this.state.options.scroll = {
			offset: 0, rowHeight: 26, rowCount: 20, itemsPerRow: 1,
			size: data.current.length, ...options
		}
		const settings = this.state.options.scroll
		const container = raw(settings.container)
		const scrollbar = raw(settings.scrollbar)
			|| container?.querySelector('[data-flow-scrollbar]')
		const height = () => Math.max(1, Number(settings.rowHeight) || 1)
		const width = () => Math.max(1, Math.floor(settings.itemsPerRow) || 1)
		const measure = () => batch(() => {
			const pixels = container.clientHeight || container.getBoundingClientRect().height
			settings.rowCount = Math.ceil(pixels / height())
			settings.offset = Math.max(0, Math.floor(container.scrollTop / height()) || 0)
		})
		if (container) {
			const win = container.ownerDocument?.defaultView || globalThis
			let frame = null
			const update = () => {
				if (frame !== null) return
				if (!win.requestAnimationFrame) return measure()
				frame = win.requestAnimationFrame(() => {
					frame = null
					measure()
				})
			}
			const observer = win.ResizeObserver ? new win.ResizeObserver(update) : null
			observer?.observe(container)
			container.addEventListener('scroll', update, {passive: true})
			const geometry = effect(measure)
			const cleanup = () => {
				if (frame !== null) win.cancelAnimationFrame(frame)
				container.removeEventListener('scroll', update)
				observer?.disconnect()
				destroy(geometry)
			}
			const key = raw(this)
			if (!cleanups.has(key)) cleanups.set(key, [])
			cleanups.get(key).push(cleanup)
		}
		return effect(() => {
			const items = data.current
			const perRow = width()
			const rows = Math.ceil(items.length / perRow)
			if (scrollbar) {
				const size = rows * height()
				settings.size = size
				scrollbar.style.height = size + 'px'
			}
			settings.data = items
			const count = Math.max(0, Math.floor(settings.rowCount) || 0)
			const offset = Math.max(0, Math.floor(settings.offset) || 0)
			const start = Math.min(offset, Math.max(0, rows - count))
			return items.slice(start * perRow, (start + count) * perRow)
		})
	}
}
