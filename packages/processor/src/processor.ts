import {
  LogReader,
  parseString,
  parseVarArgs,
} from './vendor/v8-tools/logreader.mjs';
import { Profile } from './vendor/v8-tools/profile.mjs';
import type { ProfileEntry } from './vendor/v8-tools/profile.mjs';

import { IcEntry } from './log-processing/ic-entry.js';
import { DeoptEntry } from './log-processing/deopt-entry.js';
import { CodeEntry } from './log-processing/code-entry.js';
import { splitFunctionName } from './log-processing/function-name.js';
import type { FunctionName } from './log-processing/function-name.js';
import { parseOptimizationState } from './log-processing/optimization-state.js';
import type {
  ParsedIcInfo,
  ParsedDeoptInfo,
  ParsedCodeInfo,
} from '@e18e/deopt-shared';

export interface DeoptProcessorOptions {
  silentErrors?: boolean;
}

interface FunctionInfo {
  entry: ProfileEntry | null;
  fnFile: string;
  line: number;
  column: number;
  state: number;
}

function maybeNumber(s: string): number {
  return parseInt(s);
}

function formatName(entry: ProfileEntry): {
  fnFile: string;
  line: number;
  column: number;
} {
  const name = entry.getRawName ? entry.getRawName() : entry.getName();
  const re = /(.*):([0-9]+):([0-9]+)$/;
  const array = re.exec(name);
  if (!array) return { fnFile: name, line: -1, column: -1 };
  return {
    fnFile: array[1],
    line: maybeNumber(array[2]),
    column: maybeNumber(array[3]),
  };
}

function unquote(s: string): string {
  // for some reason Node.js double quotes the file names in IC events
  return s.replace(/^"/, '').replace(/"$/, '');
}

function locationKey(file: string, line: number, column: number): string {
  return `${file}:${line}:${column}`;
}

const propertyICParser = [
  parseInt,
  parseInt,
  parseInt,
  parseInt,
  parseString,
  parseString,
  parseInt,
  parseString,
  parseString,
  parseString,
];

export class DeoptProcessor extends LogReader {
  #root: string;
  #silentErrors: boolean;
  #deserializedEntriesNames: string[];
  #profile: Profile;
  #scriptNames: Map<number, string>;
  #scriptIds: WeakMap<object, number>;
  // code entries whose script was not yet known when they were created
  #unresolvedCodeEntries: WeakMap<ProfileEntry, CodeEntry>;

  entriesIC: Map<string, IcEntry>;
  entriesDeopt: Map<string, DeoptEntry>;
  entriesCode: Map<string, CodeEntry>;

  constructor(
    root: string,
    { silentErrors = true }: DeoptProcessorOptions = {},
  ) {
    super();
    this.#root = root;
    this.#silentErrors = silentErrors;

    // LogReader requires a null-prototype dispatch table
    this.setDispatchTable(
      Object.assign(Object.create(null), {
        // Collect info about CRUD of code
        'code-creation': {
          parsers: [
            parseString,
            parseInt,
            parseInt,
            parseInt,
            parseInt,
            parseString,
            parseVarArgs,
          ],
          processor: this.#processCodeCreation.bind(this),
        },
        'code-move': {
          parsers: [parseInt, parseInt],
          processor: this.#processCodeMove.bind(this),
        },
        'code-delete': {
          parsers: [parseInt],
          processor: this.#processCodeDelete.bind(this),
        },
        'sfi-move': {
          parsers: [parseInt, parseInt],
          processor: this.#processFunctionMove.bind(this),
        },

        // Collect the scripts of code, to split code names exactly
        'script-source': {
          parsers: [parseInt, parseString],
          processor: this.#processScriptSource.bind(this),
        },
        'code-source-info': {
          parsers: [parseInt, parseInt],
          processor: this.#processCodeSourceInfo.bind(this),
        },

        // Collect deoptimization info
        'code-deopt': {
          parsers: [
            parseInt,
            parseInt,
            parseInt,
            parseInt,
            parseInt,
            parseString,
            parseString,
            parseString,
          ],
          processor: this.#processCodeDeopt.bind(this),
        },

        // Collect IC info
        LoadIC: {
          parsers: propertyICParser,
          processor: this.#processPropertyIC.bind(this, 'LoadIC'),
        },
        StoreIC: {
          parsers: propertyICParser,
          processor: this.#processPropertyIC.bind(this, 'StoreIC'),
        },
        KeyedLoadIC: {
          parsers: propertyICParser,
          processor: this.#processPropertyIC.bind(this, 'KeyedLoadIC'),
        },
        KeyedStoreIC: {
          parsers: propertyICParser,
          processor: this.#processPropertyIC.bind(this, 'KeyedStoreIC'),
        },
        StoreInArrayLiteralIC: {
          parsers: propertyICParser,
          processor: this.#processPropertyIC.bind(
            this,
            'StoreInArrayLiteralIC',
          ),
        },
      }),
    );

    this.#deserializedEntriesNames = [];
    this.#profile = new Profile();
    this.#scriptNames = new Map();
    this.#scriptIds = new WeakMap();
    this.#unresolvedCodeEntries = new WeakMap();

    this.entriesIC = new Map();
    this.entriesDeopt = new Map();
    this.entriesCode = new Map();
  }

  functionInfo(pc: number): FunctionInfo {
    const entry = this.#profile.findEntry(pc);
    if (entry === null) {
      return { entry, fnFile: '', line: -1, column: -1, state: -1 };
    }
    const { fnFile, line, column } = formatName(entry);
    return { entry, fnFile, line, column, state: entry.state };
  }

  #scriptNameOf(entry: ProfileEntry | null): string | undefined {
    if (entry === null) return undefined;
    const scriptId = this.#scriptIds.get(entry.sfi ?? entry);
    return scriptId === undefined ? undefined : this.#scriptNames.get(scriptId);
  }

  #splitName(entry: ProfileEntry | null, fnFile: string): FunctionName {
    return splitFunctionName(fnFile, this.#scriptNameOf(entry));
  }

  #processPropertyIC(
    type: string,
    pc: number,
    _timestamp: number,
    line: number,
    column: number,
    old_state: string,
    new_state: string,
    map: number,
    propertyKey: string,
    _modifier: string,
    _slow_reason: string,
  ): void {
    const { entry, fnFile, state } = this.functionInfo(pc);
    const key = locationKey(fnFile, line, column);
    let icEntry = this.entriesIC.get(key);
    if (icEntry === undefined) {
      const name = this.#splitName(entry, unquote(fnFile));
      icEntry = new IcEntry(name, line, column);
      this.entriesIC.set(key, icEntry);
    }
    icEntry.addUpdate(type, old_state, new_state, propertyKey, map, state);
  }

  // timestamp is in micro seconds
  // https://cs.chromium.org/chromium/src/v8/src/log.cc?l=892&rcl=8fecf0eff7357c1bee222f76c4e2f6fdd8759797
  #processCodeDeopt(
    timestamp: number,
    _size: number,
    code: number,
    inliningId: number,
    _scriptOffset: number,
    bailoutType: string,
    sourcePositionText: string,
    deoptReasonText: string,
  ): void {
    const { entry, fnFile, state } = this.functionInfo(code);
    const { file, line, column } =
      DeoptEntry.disassembleSourcePosition(sourcePositionText);
    if (file === null) return;

    const key = locationKey(file, line, column);
    let deoptEntry = this.entriesDeopt.get(key);
    if (deoptEntry === undefined) {
      const { functionName } = this.#splitName(entry, fnFile);
      deoptEntry = new DeoptEntry(functionName, file, line, column);
      this.entriesDeopt.set(key, deoptEntry);
    }
    deoptEntry.addUpdate(
      timestamp,
      bailoutType,
      deoptReasonText,
      state,
      inliningId,
    );
  }

  #processCodeCreation(
    type: string,
    _kind: number,
    timestamp: number,
    start: number,
    size: number,
    name: string,
    maybe_func: string[],
  ): void {
    name = this.#deserializedEntriesNames[start] || name;

    if (maybe_func.length) {
      const funcAddr = parseInt(maybe_func[0]);
      const state = parseOptimizationState(maybe_func[1]);
      this.#profile.addFuncCode(
        type,
        name,
        timestamp,
        start,
        size,
        funcAddr,
        state,
      );
      const isScript = type === 'Eval' || type === 'Script';
      const isUserFunction = type === 'JS' || type === 'LazyCompile';
      if (isUserFunction || isScript) {
        const { entry, fnFile, line, column } = this.functionInfo(start);

        // only interested in Node.js anonymous wrapper function
        // (function (exports, require, module, __filename, __dirname) {
        const isNodeWrapperFunction = line === 1 && column === 1;
        if (isScript && !isNodeWrapperFunction) return;

        const key = locationKey(fnFile, line, column);
        let code = this.entriesCode.get(key);
        if (code === undefined) {
          code = new CodeEntry({
            name: this.#splitName(entry, fnFile),
            line,
            column,
            isScript,
          });
          this.entriesCode.set(key, code);
          if (entry !== null && this.#scriptNameOf(entry) === undefined) {
            this.#unresolvedCodeEntries.set(entry, code);
          }
        }
        code.addUpdate(timestamp, state);
      }
    } else {
      this.#profile.addCode(type, name, timestamp, start, size);
    }
  }

  #processCodeMove(from: number, to: number): void {
    this.#profile.moveCode(from, to);
  }

  #processCodeDelete(start: number): void {
    this.#profile.deleteCode(start);
  }

  #processFunctionMove(from: number, to: number): void {
    this.#profile.moveSharedFunctionInfo(from, to);
  }

  #processScriptSource(scriptId: number, name: string): void {
    this.#scriptNames.set(scriptId, name);
  }

  // Logged right after the code-creation of the code at `start`
  #processCodeSourceInfo(start: number, scriptId: number): void {
    const entry = this.#profile.findEntry(start);
    if (entry === null) return;
    this.#scriptIds.set(entry.sfi ?? entry, scriptId);

    const code = this.#unresolvedCodeEntries.get(entry);
    if (code === undefined) return;
    this.#unresolvedCodeEntries.delete(entry);
    code.setName(this.#splitName(entry, formatName(entry).fnFile));
  }

  override printError(msg: string): void {
    if (this.#silentErrors) return;
    console.trace();
    console.error(msg);
  }

  async processString(content: string): Promise<void> {
    const end = content.length;
    let current = 0;
    let next = 0;
    while (current < end) {
      next = content.indexOf('\n', current);
      if (next === -1) break;
      const line = content.substring(current, next);
      current = next + 1;
      await this.processLogLine(line);
    }
  }

  filterIcStateChanges(): void {
    const emptyEntries = new Set<string>();
    for (const [key, entry] of this.entriesIC) {
      entry.filterIcStateChanges();
      if (entry.updates.length === 0) emptyEntries.add(key);
    }
    for (const key of emptyEntries) this.entriesIC.delete(key);
  }

  toParsed(): {
    ics: ParsedIcInfo[];
    deopts: ParsedDeoptInfo[];
    codes: ParsedCodeInfo[];
    root: string;
  } {
    const ics: ParsedIcInfo[] = [];
    for (const entry of this.entriesIC.values()) {
      ics.push(entry.toParsed());
    }
    const deopts: ParsedDeoptInfo[] = [];
    for (const entry of this.entriesDeopt.values()) {
      deopts.push(entry.toParsed());
    }
    const codes: ParsedCodeInfo[] = [];
    for (const entry of this.entriesCode.values()) {
      codes.push(entry.toParsed());
    }
    return { ics, deopts, codes, root: this.#root };
  }

  toJSON(indent: number = 2): string {
    return JSON.stringify(this.toParsed(), null, indent);
  }
}
