# First Orders 2: camera more

- **Trigger:** `PlayerChoice, { choice: 2 }`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `camera_more` | Comms (waits) | Sergeant Marlow | dry | Slide the view to the edges and back. The range isn't going anywhere. | Arrow keys or WASD to move, wheel to zoom |  |
| `seen_enough` | Choice | (game) |  | Seen enough? |  |  |
| `ready` | Answer | (game) |  | Ready |  |  |
| `again` | Answer | (game) |  | Tell me again |  |  |

## Mission logic

```js
on(PlayerChoice, { choice: 2 }, () => {
  commsWait(S_CAMERA_MORE, BOTTOM);
  ask(S_SEEN_ENOUGH, S_READY, S_AGAIN);
});
```
