# Invalid event binding

Check the named entry in the app's `events` map. Give it an action name
and choose one way to subscribe.

- For native events, supply a type and either `target: 'window'` or a
  method returning an EventTarget, such as `target() { return this.container }`.
- For a custom source, provide `subscribe(notify)` and return a cleanup
  function, such as `() => observer.disconnect()`. Omit target and type.

Setup must be synchronous. If the source needs asynchronous preparation,
await it in the app's `start()` first. An optional `when()` must return
true or false. A destroyed controller cannot be installed again.
See [subscription examples and timing](../../reference/events.md).
