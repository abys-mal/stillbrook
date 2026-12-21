import { publicAsset } from "../lib/public-asset";
import type { Hymn } from './model';

let pack: Promise<Hymn[]> | undefined;

export function loadHymns() {
  return pack ??= fetch(publicAsset('resources/hymns.json')).then(async (response) => {
    if (!response.ok) throw Error('hymn-pack');
    const data = await response.json();
    if (data.version !== 1 || !Array.isArray(data.hymns)) throw Error('hymn-pack');
    return data.hymns as Hymn[];
  }).catch((error) => { pack = undefined; throw error; });
}

