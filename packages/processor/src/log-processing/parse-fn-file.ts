import { normalizeFile } from './normalize-file.js';

// The space before an absolute path or a URL
const fileStartRx = / (?=\/|\\\\|[a-z]:[\\/]|[a-z][a-z\d+.-]+:)/i;

// Both the function name and the file can contain spaces,
// e.g. `get foo /my project/adders.js`
export function parseFnFile(fnFile: string): {
  functionName: string;
  file: string;
} {
  let separator = fnFile.search(fileStartRx);
  if (separator === -1) separator = fnFile.lastIndexOf(' ');
  if (separator === -1) return { functionName: fnFile, file: '' };
  return {
    functionName: fnFile.slice(0, separator),
    file: normalizeFile(fnFile.slice(separator + 1)),
  };
}
