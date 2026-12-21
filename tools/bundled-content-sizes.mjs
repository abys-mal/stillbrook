import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export async function bundledContentSizes(root) {
  async function total(folder, filter) {
    const files = await readdir(new URL(folder, root), { recursive: true, withFileTypes: true });
    const values = await Promise.all(files.filter((item) => item.isFile() && filter(item.name)).map((item) =>
      stat(join(item.parentPath, item.name)).then((info) => info.size)));
    return values.reduce((sum, bytes) => sum + bytes, 0);
  }
  return {
    texts: await total('bible/', () => true) + await total('resources/', (file) => /\.(json|pack)$/i.test(file)),
    scores: await total('resources/', (file) => /\.(pdf|png|gif|jpeg|jpg)$/i.test(file)),
    images: await total('creator/', (file) => /\.(webp|ttf)$/i.test(file)),
    bundledAudio: await total('resources/', (file) => /\.(mp3|wav|mid|ogg)$/i.test(file)),
  };
}
