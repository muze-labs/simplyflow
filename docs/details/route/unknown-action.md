# Unknown route action

Check the path in the error against your route table. A string route
handler names an action on the same app.

```js
routes: { '/contacts/:id': 'showContact' },
actions: {
  showContact(params) { this.data.selected = params.id }
}
```

If the action belongs to a component, include it in the app before
matching the route. See [routes](../../reference/route.md).
