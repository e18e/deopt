import { severityOfOptimizationState } from './optimization-state.js';
import type { FunctionName } from './function-name.js';
import type { ParsedCodeUpdate, ParsedCodeInfo } from '@e18e/deopt-shared';

export class CodeEntry {
  #functionName: string;
  #file: string;
  #line: number;
  #column: number;
  #isScript: boolean;
  updates: ParsedCodeUpdate[];

  constructor({
    name,
    line,
    column,
    isScript,
  }: {
    name: FunctionName;
    line: number;
    column: number;
    isScript: boolean;
  }) {
    this.#functionName = name.functionName;
    this.#file = name.file;
    this.#line = line;
    this.#column = column;
    this.#isScript = isScript;

    this.updates = [];
  }

  // V8 logs a code object's script after its creation, so the name may be
  // corrected once that is known
  setName({ functionName, file }: FunctionName): void {
    this.#functionName = functionName;
    this.#file = file;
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
