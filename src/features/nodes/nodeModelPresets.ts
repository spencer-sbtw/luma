/** Physical positions for offline planning only; no discovery or device configuration. */
export const nodeModelPresets = [
  { model: "NETRON EP2", ports: 2 },
  { model: "grandMA2 NPU", ports: 8 },
  { model: "grandMA3 processing unit M", ports: 8 },
  { model: "grandMA3 processing unit L", ports: 8 },
  { model: "grandMA3 processing unit XL", ports: 8 },
] as const;
