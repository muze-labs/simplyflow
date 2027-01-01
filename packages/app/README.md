# @muze-labs/simplyflow-app

Application layer helpers extracted from SimplyFlow: app setup, commands, actions, events, routes, behaviors, includes, shortcuts, path, suggest, and highlight helpers.

```javascript
import { app } from '@muze-labs/simplyflow-app'
```

`app()` creates a reactive `app.data` object and binds `data-simply-*` attributes in the app container. Custom binding transformers can be passed through the app constructor:

```javascript
const myApp = app({
  data: {
    id: 42
  },
  transformers: {
    itemLink(context, next) {
      context.value = { href: `#item/${context.value}` }
      next(context)
    }
  }
})
```

This package depends on the state and bind packages, is pure ESM, and is marked as side-effect-free for bundlers.

The `attribute` option selects the binding attribute prefix, just as in `simply.bind`. It defaults to `data-simply`. For example, `app({ attribute: 'data-flow', data: { title: 'Hello' } })` binds `data-flow-field="title"` and leaves SimplyEdit's `data-simply-field` attributes alone. Commands still use `data-simply-command`.

## Events

Declare `events` on an app or component to call an action when an event
arrives. For example, `events: { resized: { target: 'window', type: 'resize',
action: 'measure' } }` calls `this.actions.measure(event)` on resize.
Subscriptions start after startup and stop on app destruction.
See the [events reference](https://github.com/muze-labs/simplyflow/blob/main/docs/reference/events.md).
