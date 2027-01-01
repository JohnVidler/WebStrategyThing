# First Orders 1: welcome

- **Trigger:** `Start`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `welcome` | Comms (waits) | Sergeant Marlow | warm | Marlow here. You have four Scouts, and nothing out here can hurt them. |  |  |
| `camera` | Comms (waits) | Sergeant Marlow | dry | Have a look around first. You can't command what you can't see. | Arrow keys or WASD to move, wheel to zoom |  |
| `seen_enough` | Choice | (game) |  | Seen enough? |  |  |
| `ready` | Answer | (game) |  | Ready |  |  |
| `again` | Answer | (game) |  | Tell me again |  |  |

## Mission logic

```js
on(Start, () => {
  immune(F_YOU, ON);
  commsWait(S_WELCOME, BOTTOM);
  commsWait(S_CAMERA, BOTTOM);
  ask(S_SEEN_ENOUGH, S_READY, S_AGAIN);
});
```
