# Missing template

A reference such as `<template rel="card"></template>` looks for a template
with the matching ID inside this binding's container. A template in another
app or outside the container cannot satisfy it. Inspect the reference
attached to the error and check the exact spelling.

```html
<main>
  <template id="card"><article data-simply-field="title"></article></template>
  <div data-simply-list="books"><template rel="card"></template></div>
</main>
```

Mount the app on `main`, or supply `card` in the app's `templates` map.
See [refreshing a template](../../reference/bind.md#refreshing-a-template).
