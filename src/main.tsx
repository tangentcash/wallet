import { Buffer } from 'buffer'
import { AppData, SsrMarker } from "./core/app";
import "@radix-ui/themes/styles.css";
import './main.css';

globalThis.Buffer = Buffer;
console.log("%cSTOP! Do not enter any commands you do not understand, your wallet might be at risk.", "font: 2em sans-serif; padding: 6px 12px; color: yellow; border-radius: 8px; background-color: red;");

const marker = document.getElementById('__ssr_data__') as HTMLScriptElement | null;
if (marker != null) {
  try {
    const parsed = SsrMarker.deserialize<{ path: string, at: number, data: Record<string, unknown> }>(marker.textContent || '');
    if (parsed != null && typeof parsed.path == 'string' && parsed.path == location.pathname + location.search && Date.now() - parsed.at < SsrMarker.maxAgeMs)
      AppData.preload(parsed.data, parsed.path);
  } finally {
    marker.remove();
  }
}

AppData.main();