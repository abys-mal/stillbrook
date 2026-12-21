import { searchCorpus, type SearchRequest } from './search';

let latest = 0;
self.onmessage = async (event: MessageEvent<{ id: number; query: SearchRequest }>) => {
  const { id, query } = event.data;
  latest = id;
  try {
    const report = await searchCorpus(query, async () => {
      await new Promise<void>((resume) => setTimeout(resume, 0));
      if (id !== latest) throw Error('Superseded search');
    });
    if (id === latest) self.postMessage({ id, report });
  } catch {
    if (id === latest) self.postMessage({ id, error: true });
  }
};

