import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeDiagnostic,
  highestSeverity,
  highestSeverityUpdate,
  ICState,
  issueForDiagnostic,
  listDiagnostics,
  lowestSeverity,
  MIN_SEVERITY,
  optimizationTier,
  tipForDiagnostic,
} from '../lib/main.js';
import type {
  Diagnostic,
  Group,
  Location,
  ProcessedCodeInfo,
  ProcessedCodeUpdate,
  ProcessedDeoptInfo,
  ProcessedDeoptUpdate,
  ProcessedIcInfo,
  ProcessedIcUpdate,
} from '../lib/main.js';

const location: Location = {
  functionName: 'fn',
  file: 'file.js',
  line: 1,
  column: 1,
};

function icUpdate(update: Partial<ProcessedIcUpdate>): ProcessedIcUpdate {
  return {
    type: 'LoadIC',
    oldState: ICState.UNINITIALIZED,
    newState: ICState.MONOMORPHIC,
    key: 'key',
    map: '0x1',
    optimizationState: 0,
    severity: MIN_SEVERITY,
    oldStateName: 'uninitialized',
    oldStateSeverity: MIN_SEVERITY,
    newStateName: 'monomorphic',
    newStateSeverity: MIN_SEVERITY,
    ...update,
  };
}

function deoptUpdate(
  update: Partial<ProcessedDeoptUpdate>,
): ProcessedDeoptUpdate {
  return {
    timestamp: 0,
    bailoutType: 'eager',
    deoptReason: '',
    optimizationState: 0,
    inlined: false,
    severity: MIN_SEVERITY,
    ...update,
  };
}

function codeUpdate(stateName: string): ProcessedCodeUpdate {
  return { timestamp: 0, state: 0, severity: MIN_SEVERITY, stateName };
}

function icInfo(info: Partial<ProcessedIcInfo>): ProcessedIcInfo {
  return { ...location, id: 0, severity: MIN_SEVERITY, updates: [], ...info };
}

function deoptInfo(info: Partial<ProcessedDeoptInfo>): ProcessedDeoptInfo {
  return { ...location, id: 0, severity: MIN_SEVERITY, updates: [], ...info };
}

function codeInfo(info: Partial<ProcessedCodeInfo>): ProcessedCodeInfo {
  return {
    ...location,
    id: 0,
    severity: MIN_SEVERITY,
    isScript: false,
    updates: [],
    ...info,
  };
}

const ic = (...updates: Partial<ProcessedIcUpdate>[]): Diagnostic => ({
  kind: 'ic',
  info: icInfo({ updates: updates.map(icUpdate) }),
});
const deopt = (...updates: Partial<ProcessedDeoptUpdate>[]): Diagnostic => ({
  kind: 'deopt',
  info: deoptInfo({ updates: updates.map(deoptUpdate) }),
});
const code = (...stateNames: string[]): Diagnostic => ({
  kind: 'code',
  info: codeInfo({ updates: stateNames.map(codeUpdate) }),
});

function createGroup({
  codes = {},
  deopts = {},
  ics = {},
}: {
  codes?: Record<string, ProcessedCodeInfo>;
  deopts?: Record<string, ProcessedDeoptInfo>;
  ics?: Record<string, ProcessedIcInfo>;
}): Group {
  return {
    codes: new Map(Object.entries(codes)),
    deopts: new Map(Object.entries(deopts)),
    ics: new Map(Object.entries(ics)),
    codeLocations: Object.keys(codes),
    deoptLocations: Object.keys(deopts),
    icLocations: Object.keys(ics),
    summary: {
      icSeverities: [],
      deoptSeverities: [],
      codeSeverities: [],
      codeStates: [],
      severityScore: 0,
      hasCriticalSeverities: false,
    },
  };
}

describe('highestSeverity', () => {
  test('returns the highest severity', () => {
    const infos = [{ severity: 1 }, { severity: 3 }, { severity: 2 }];
    assert.equal(highestSeverity(infos), 3);
  });

  test('returns the minimum severity for an empty list', () => {
    assert.equal(highestSeverity([]), MIN_SEVERITY);
  });
});

describe('lowestSeverity', () => {
  test('returns the lowest severity', () => {
    const infos = [{ severity: 3 }, { severity: 2 }, { severity: 3 }];
    assert.equal(lowestSeverity(infos), 2);
  });
});

describe('highestSeverityUpdate', () => {
  test('returns the first of the most severe updates', () => {
    const first = deoptUpdate({ severity: 3 });
    const updates = [
      deoptUpdate({ severity: 1 }),
      first,
      deoptUpdate({ severity: 3 }),
    ];
    assert.equal(highestSeverityUpdate(updates), first);
  });
});

describe('optimizationTier', () => {
  test('orders the tiers', () => {
    const tiers = ['interpreted', 'sparkplug', 'maglev', 'optimized'];
    assert.deepEqual(tiers.map(optimizationTier), [0, 1, 2, 3]);
  });

  test('returns -1 for states without a tier', () => {
    assert.equal(optimizationTier('compiled'), -1);
    assert.equal(optimizationTier('unknown'), -1);
  });
});

describe('listDiagnostics', () => {
  test('hides the minimum severity by default', () => {
    const visible = { line: 1, column: 1, severity: 2 };
    const hidden = { line: 2, column: 1, severity: MIN_SEVERITY };
    const group = createGroup({
      codes: { visible: codeInfo(visible), hidden: codeInfo(hidden) },
      deopts: { visible: deoptInfo(visible), hidden: deoptInfo(hidden) },
      ics: { visible: icInfo(visible), hidden: icInfo(hidden) },
    });

    assert.deepEqual(listDiagnostics(group), [
      { kind: 'code', info: codeInfo(visible) },
      { kind: 'deopt', info: deoptInfo(visible) },
      { kind: 'ic', info: icInfo(visible) },
    ]);
  });

  test('includes the minimum severity when asked to', () => {
    const info = icInfo({ line: 1, column: 1, severity: MIN_SEVERITY });
    const group = createGroup({ ics: { info } });

    assert.deepEqual(listDiagnostics(group), []);
    assert.deepEqual(listDiagnostics(group, { includeAllSeverities: true }), [
      { kind: 'ic', info },
    ]);
  });

  test('sorts by line, then column, then highest severity', () => {
    const group = createGroup({
      codes: { a: codeInfo({ line: 10, column: 1, severity: 3 }) },
      deopts: {
        b: deoptInfo({ line: 2, column: 9, severity: 2 }),
        c: deoptInfo({ line: 2, column: 3, severity: 2 }),
      },
      ics: { d: icInfo({ line: 2, column: 3, severity: 3 }) },
    });

    const positions = listDiagnostics(group).map(
      ({ kind, info }) =>
        `${kind} ${info.line}:${info.column} (${info.severity})`,
    );
    assert.deepEqual(positions, [
      'ic 2:3 (3)',
      'deopt 2:3 (2)',
      'deopt 2:9 (2)',
      'code 10:1 (3)',
    ]);
  });

  test('skips locations without a diagnostic', () => {
    const group = createGroup({});
    group.codeLocations.push('missing');
    group.deoptLocations.push('missing');
    group.icLocations.push('missing');

    assert.deepEqual(listDiagnostics(group), []);
  });
});

describe('describeDiagnostic', () => {
  test('uses the most severe ic update', () => {
    const diagnostic = ic(
      { severity: 3, newStateName: 'megamorphic' },
      { severity: 1, newStateName: 'monomorphic' },
    );
    assert.equal(describeDiagnostic(diagnostic), 'IC changed to megamorphic');
  });

  test('uses the deopt reason', () => {
    const diagnostic = deopt({
      severity: 3,
      deoptReason: 'wrong map',
      bailoutType: 'eager',
    });
    assert.equal(describeDiagnostic(diagnostic), 'deoptimized: wrong map');
  });

  test('falls back to the bailout type without a deopt reason', () => {
    const diagnostic = deopt({
      severity: 2,
      deoptReason: '',
      bailoutType: 'lazy',
    });
    assert.equal(describeDiagnostic(diagnostic), 'deoptimized: lazy');
  });

  test('uses the last code state', () => {
    const diagnostic = code('interpreted', 'optimized');
    assert.equal(describeDiagnostic(diagnostic), 'ended as optimized');
  });
});

describe('issueForDiagnostic', () => {
  test('names the ic state', () => {
    const diagnostic = ic({ severity: 2, newStateName: 'polymorphic' });
    assert.equal(issueForDiagnostic(diagnostic), 'ic: polymorphic');
  });

  test('names the deopt reason or the bailout type', () => {
    const update = { severity: 3, bailoutType: 'eager' };
    assert.equal(
      issueForDiagnostic(deopt({ ...update, deoptReason: 'not a Smi' })),
      'deopt: not a Smi',
    );
    assert.equal(
      issueForDiagnostic(deopt({ ...update, deoptReason: '' })),
      'deopt: eager',
    );
  });

  test('names the last code state when the tier only goes up', () => {
    const diagnostic = code('compiled', 'interpreted', 'maglev', 'optimized');
    assert.equal(issueForDiagnostic(diagnostic), 'code: optimized');
  });

  test('reports churn when a tier repeats', () => {
    const diagnostic = code('interpreted', 'optimized', 'optimized');
    assert.equal(issueForDiagnostic(diagnostic), 'code: optimization churn');
  });

  test('reports a drop when the tier goes down', () => {
    const diagnostic = code('optimized', 'interpreted', 'optimized');
    assert.equal(issueForDiagnostic(diagnostic), 'code: optimization dropped');
  });

  test('ignores states without a tier', () => {
    const diagnostic = code('optimized', 'compiled');
    assert.equal(issueForDiagnostic(diagnostic), 'code: compiled');
  });
});

describe('tipForDiagnostic', () => {
  test('gives different tips for churn and drops', () => {
    const churned = tipForDiagnostic(code('optimized', 'optimized'));
    const dropped = tipForDiagnostic(code('optimized', 'interpreted'));
    assert.ok(churned);
    assert.ok(dropped);
    assert.match(churned, /re-optimized this function repeatedly/);
    assert.match(dropped, /fell back to a lower tier/);
  });

  test('gives a tip for megamorphic and generic ics', () => {
    for (const newState of [ICState.MEGAMORPHIC, ICState.GENERIC]) {
      const tip = tipForDiagnostic(ic({ severity: 3, newState }));
      assert.ok(tip);
      assert.match(tip, /too many different object shapes/);
    }
  });

  test('gives a tip for known deopt reasons', () => {
    const tips: Record<string, RegExp> = {
      'not a Smi': /expected a small integer/,
      'not a Number': /expected a number/,
      'wrong call target': /function called here varied too much/,
      'wrong map': /object with a different shape/,
    };
    for (const [deoptReason, expected] of Object.entries(tips)) {
      const tip = tipForDiagnostic(deopt({ severity: 3, deoptReason }));
      assert.ok(tip);
      assert.match(tip, expected);
    }
  });

  test('returns null when there is nothing to suggest', () => {
    const diagnostics = [
      code('interpreted', 'optimized'),
      ic({ severity: 2, newState: ICState.POLYMORPHIC }),
      deopt({ severity: 3, deoptReason: 'out of bounds' }),
    ];
    for (const diagnostic of diagnostics) {
      assert.equal(tipForDiagnostic(diagnostic), null);
    }
  });
});
