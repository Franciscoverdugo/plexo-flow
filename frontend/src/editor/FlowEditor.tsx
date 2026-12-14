import { useEffect, useRef } from "react";
import { FlowEngine } from "./engine";

type Props = {
  map: any;
  readOnly?: boolean;
  unit?: string;
  processes?: { id: number; code: string; name: string }[];
  processId?: number;
  badges?: Record<string, any>;
  highlight?: Record<string, string>;
  onChange?: (map: any) => void;
  onSelect?: (node: any | null) => void;
  onDrill?: (processId: number) => void;
  /** Change this key to reload the map from props (e.g. after switching revision). */
  mapKey?: string | number;
};

/** React wrapper: the engine owns the DOM inside the div; props are pushed to it. */
export default function FlowEditor(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const eng = useRef<any>(null);
  const cb = useRef(p);
  cb.current = p;

  useEffect(() => {
    // The engine gets its own inner element so cleanup (which replaces that element) never detaches the React node.
    const host = document.createElement("div");
    ref.current!.appendChild(host);
    const e = new FlowEngine(host, {
      readOnly: p.readOnly, unit: p.unit || "days", processes: p.processes || [], processId: p.processId, badges: p.badges || {}, highlight: p.highlight || {},
      onChange: (m: any) => cb.current.onChange?.(m),
      onSelect: (n: any) => cb.current.onSelect?.(n),
      onDrill: (id: number) => cb.current.onDrill?.(id),
    });
    eng.current = e;
    e.setMap(p.map);
    return () => { e.destroy(); if (ref.current) ref.current.innerHTML = ""; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { eng.current?.setMap(p.map); }, [p.mapKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    eng.current?.setOptions({ readOnly: p.readOnly, unit: p.unit || "days", processes: p.processes || [], processId: p.processId, badges: p.badges || {}, highlight: p.highlight || {} });
  }, [p.readOnly, p.unit, p.processes, p.processId, p.badges, p.highlight]);

  return <div ref={ref} />;
}
