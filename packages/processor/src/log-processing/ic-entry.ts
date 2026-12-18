import { parseIcState, severityIcState } from './ic-state.js';
import type { FunctionName } from './function-name.js';
import type { ParsedIcUpdate, ParsedIcInfo } from '@e18e/deopt-shared';

export class IcEntry {
  functionName: string;
  file: string;
  line: number;
  column: number;
  updates: ParsedIcUpdate[];

  constructor(
    { functionName, file }: FunctionName,
    line: number,
    column: number,
  ) {
    this.functionName = functionName;
    this.file = file;
    this.line = line;
    this.column = column;
    this.updates = [];
  }

  addUpdate(
    type: string,
    oldState: string,
    newState: string,
    key: string,
    map: number,
    optimizationState: number,
  ): void {
    const parsedOldState = parseIcState(oldState);
    const parsedNewState = parseIcState(newState);
    const severity = severityIcState(parsedNewState);

    this.updates.push({
      type,
      oldState: parsedOldState,
      newState: parsedNewState,
      key,
      map: map.toString(16),
      optimizationState,
      severity,
    });
  }

  filterIcStateChanges(): void {
    this.updates = this.updates.filter((x) => x.oldState !== x.newState);
  }

  toParsed(): ParsedIcInfo {
    return {
      functionName: this.functionName,
      file: this.file,
      line: this.line,
      column: this.column,
      updates: this.updates,
    };
  }
}
