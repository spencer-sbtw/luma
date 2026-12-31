export type PlotDevice = { id: string; name: string; x: number; y: number; detail?: string; markerSize?: number };

export function DeviceDot({ name, detail }: Pick<PlotDevice, "name" | "detail">) {
  return <>
    <span className="node-core" />
    <span className="plot-caption"><span>{name}</span>{detail && <small>{detail}</small>}</span>
  </>;
}
