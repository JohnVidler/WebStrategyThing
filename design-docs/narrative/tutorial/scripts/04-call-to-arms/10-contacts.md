# Call to Arms 10: contacts

- **Trigger:** `Timer, { ids: [2] }`
- **Only if:** `sent === 0 && step < 5`
- **Note:** The skirmish: 15 seconds after the muster, or after five minutes whatever has happened.

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `contacts` | Comms | Control | level | Commander, this is Control. We're tracking contacts on the road. It's a small group, heading your way. |  |  |
| `first_fight` | Comms | Sergeant Marlow | brisk | That's your Scouts' first fight. |  | `count(F_YOU, C_SCOUT, ANY) > 0` |
| `defend` | Comms | Sergeant Marlow | brisk | Select them, and using the attack action, select down the road to meet the drones, weapons hot. | Select your Scouts, press [key orderAttack], then click the drones on the road | `count(F_YOU, C_SCOUT, ANY) > 0` |
| `seven_scheduled` | Comms | Seven | machine | This is a scheduled attack. Please do not be alarmed. |  |  |

## Mission logic

```js
on(Timer, { ids: [2] }, () => {
  if (sent === 0 && step < 5) {
    sent = 1;
    spawn(C_TRAINING_DRONE, F_TRAINING_DRONES, MK_CHOKE, 2, 1);
    orderGroup(1, ATTACK, MK_HOME);
    sound(SND_ALARM);
    poi(MK_CHOKE);
    objective(O_ATTACK, SHOWN);
    comms(S_CONTACTS, CRITICAL);
    if (count(F_YOU, C_SCOUT, ANY) > 0) {
      comms(S_FIRST_FIGHT, BOTTOM);
      comms(S_DEFEND, BOTTOM);
    }
    comms(S_SEVEN_SCHEDULED, BOTTOM);
    after(400, 7);
  }
});
```
