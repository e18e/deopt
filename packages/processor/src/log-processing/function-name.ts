import { normalizeFile } from './normalize-file.js';

export interface FunctionName {
  functionName: string;
  file: string;
}

/**
 * Splits a V8 code name (`<function name> <script name>`, with any trailing
 * `:line:column` already removed) into its function name and file.
 *
 * Both parts may contain spaces (e.g. `get foo`, `/My Project/a.js`), so the
 * split is only exact when the script name is known (from the log's
 * `code-source-info`/`script-source` events). Otherwise it falls back to
 * splitting on the last space, as V8's own tools do.
 */
export function splitFunctionName(
  fnFile: string,
  scriptName: string | undefined,
): FunctionName {
  if (scriptName !== undefined && fnFile.endsWith(` ${scriptName}`)) {
    return {
      functionName: fnFile.slice(0, -scriptName.length - 1),
      file: normalizeFile(scriptName),
    };
  }
  const index = fnFile.lastIndexOf(' ');
  if (index === -1) return { functionName: fnFile, file: '' };
  return {
    functionName: fnFile.slice(0, index),
    file: normalizeFile(fnFile.slice(index + 1)),
  };
}
