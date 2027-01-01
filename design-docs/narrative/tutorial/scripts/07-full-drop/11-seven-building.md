# The Full Drop 11: seven building

- **Triggers (any one):** `Destroyed, { faction: F_TRAINING_DRONES, class: C_HQ }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_CHARGING_PAD }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_SOLAR_ARRAY }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_WIND_TURBINE }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_SMALL_ENERGY_STORAGE }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_POWER_PYLON }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_LIGHT_FACTORY }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_VEHICLE_FACTORY }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_HEAVY_FACTORY }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_RESOURCE_SILO }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_LASER_TURRET }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_FLAK_TURRET }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_RADAR_TOWER }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_SPOTLIGHT_TOWER }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_ENERGY_STORAGE }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_STEAM_PLANT }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_CONSTRUCTION_TOWER }`, `Destroyed, { faction: F_TRAINING_DRONES, class: C_SHIELD_TOWER }`
- **Only if:** `over === 0 && saidBuilding === 0`

## Lines

| String | Shown as | Speaker | Delivery | Text | On-screen help | Variant |
| --- | --- | --- | --- | --- | --- | --- |
| `seven_building` | Comms | Seven | machine | A building is missing. Please return it. |  |  |

## Mission logic

```js
on(Destroyed, { faction: F_TRAINING_DRONES, class: C_HQ }, () => {
  if (over === 0 && saidBuilding === 0) {
    saidBuilding = 1;
    comms(S_SEVEN_BUILDING, BOTTOM);
  }
});
```
