// Reads an Anki export (.apkg / .colpkg) in the browser, including scheduling info.
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { unzipSync } from 'fflate';
import { decompress } from 'fzstd';
import type { ParsedCollection } from './ankiCore';
import { readCollection } from './ankiRead';

export async function parseAnkiFile(file: File, rolloverHour: number): Promise<ParsedCollection> {
  const zip = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => f.name.startsWith('collection.'),
  });
  let bytes: Uint8Array | undefined;
  if (zip['collection.anki21b']) bytes = decompress(zip['collection.anki21b']);
  else bytes = zip['collection.anki21'] ?? zip['collection.anki2'];
  if (!bytes) throw new Error('No Anki collection found in this file.');

  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const db = new SQL.Database(bytes);
  try {
    return readCollection(db, rolloverHour);
  } finally {
    db.close();
  }
}
