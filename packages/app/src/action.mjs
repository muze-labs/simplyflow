import { unknown } from './diagnostics.mjs'

const warnedUnknownActions = new WeakMap()

export function actions(options) 
{
	if (options.app) {
		const functionHandler = {
			apply(target, thisArg, argumentsList)
			{
				try {
					const result = target(...argumentsList)
					if (result instanceof Promise) {
						return result.catch(err => {
							return options.app.onError(err, target)
						})
					}
					return result
				} catch(err) {
					return options.app.onError(err, target)
				}
			}
		}

		const actionHandler = {
			get(target, property)
			{
				if (!Object.hasOwn(target, property)) {
					warnUnknownAction(target, property)
					return undefined
				}
				if (options.app.onError) {
					return new Proxy(target[property].bind(options.app), functionHandler)
				} else {
					return target[property].bind(options.app)
				}
			}
		}
		return new Proxy(options.actions, actionHandler)
	} else {
		return options
	}
}

function warnUnknownAction(actions, property)
{
	if (typeof property !== 'string') {
		return
	}

	let warned = warnedUnknownActions.get(actions)
	if (!warned) {
		warned = new Set()
		warnedUnknownActions.set(actions, warned)
	}
	if (warned.has(property)) {
		return
	}
	warned.add(property)

	console.warn(unknown('action', property, Object.keys(actions)))
}
