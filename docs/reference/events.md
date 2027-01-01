# Events

An event declaration connects a source to a named action. Use commands for
buttons and forms, behaviors for an element's lifetime, and events for
subscriptions that belong to an app or component.

```js
const viewport = {
  events: {
    resized: { target: 'window', type: 'resize', action: 'measure' }
  },
  actions: {
    measure() {
      this.data.width = this.container.clientWidth
    }
  }
}

const page = simply.app({
  components: { viewport },
  start() { this.actions.measure() }
})
```

A window target means the window that owns the app container, including
inside an iframe. For any other EventTarget, use a synchronous method such
as `target() { return this.container.ownerDocument }`. The action receives
the original event, including any `detail`. Native event dispatch does not
wait for a returned promise.

## Other subscriptions

Use `subscribe(notify)` instead of `target` and `type` when you need listener
options, an observer, or a library's own subscription API.

```js
const page = simply.app({
  events: {
    resized: {
      when() { return typeof ResizeObserver === 'function' },
      subscribe(notify) {
        const observer = new ResizeObserver(notify)
        observer.observe(this.container)
        return () => observer.disconnect()
      },
      action: 'measure'
    }
  },
  actions: {
    measure(entries) {
      this.data.width = entries[0].contentRect.width
    }
  }
})
```

The methods run with the app as `this`. Each activation calls the optional
`when()` once. It must return a boolean synchronously. A false result skips
the connection. A subscription may call `notify(...args)` immediately.
It forwards the arguments and returns the action's result or promise.
Action failures use the usual [onError handling](action.md#error-handling).

Return a cleanup function synchronously. If setup fails before returning
that function, undo any partial setup yourself. SimplyFlow disconnects
previously registered sources in reverse order. A retained callback stops
forwarding, even if a later activation creates a new connection.

## Timing and editing

The controller is available during the app's `start()`. Automatic activation
follows successful startup, including an asynchronous start, before route
handling begins. If your host initializes later, set `autoStartEvents: false`
on the app and call `page.eventBindings.start()` when ready.

Components contribute named descriptors to `page.events`. Overriding just
`action` keeps the component's target and type. Each notification looks up
the current action, so replacing `page.actions.measure` works immediately.
To change a descriptor or recheck conditions, stop and start the bindings.

```js
page.eventBindings.stop()
page.events.resized.action = 'measure'
page.eventBindings.start()
```

Starting twice does not duplicate listeners. Stopping twice is safe.
`page.eventBindings.destroy()` permanently disposes the controller.
`page.destroy()` does this automatically and releases the rest of the app.
A failure during automatic activation disposes the app. A failed manual
start can be retried after correcting the declaration.

For an existing host using the experimental events extension, remove
the separate package. SimplyFlow now composes and installs events.
The compatibility helper `installEvents(app)` from
`@muze-labs/simplyflow/app` returns the existing controller. It does not
start it. Hosts using the helper with their own app object must provide
an actions map, events map and destroy function, and dispose the controller
during shutdown.
