import { severityOfOptimizationState } from './optimization-state.js';
import { parseFnFile } from './parse-fn-file.js';
import type { ParsedCodeUpdate, ParsedCodeInfo } from '@e18e/deopt-shared';

export class CodeEntry {
  #functionName: string;
  #file: string;
  #line: number;
  #column: number;
  #isScript: boolean;
  updates: ParsedCodeUpdate[];

  constructor({
    fnFile,
    line,
    column,
    isScript,
  }: {
    fnFile: string;
    line: number;
    column: number;
    isScript: boolean;
  }) {
    const { functionName, file } = parseFnFile(fnFile);
    this.#functionName = functionName;
    this.#file = file;
    this.#line = line;
    this.#column = column;
    this.#isScript = isScript;

    this.updates = [];
  }

  addUpdate(timestamp: number, state: number): void {
    const severity = severityOfOptimizationState(state);
    this.updates.push({ timestamp, state, severity });
  }

  toParsed(): ParsedCodeInfo {
    return {
      functionName: this.#functionName,
      file: this.#file,
      line: this.#line,
      column: this.#column,
      isScript: this.#isScript,
      updates: this.updates,
    };
  }
}
