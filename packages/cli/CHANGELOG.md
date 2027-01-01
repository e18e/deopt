# @e18e/deopt

## 0.3.3

### Patch Changes

- 8f14111: fix: handle new v8 OSR and IC states (homomorphic IC, megadom IC, maglev OSR, turbofan OSR)
- 6a1878b: Explicitly parse function names so we can handle spaces in names and paths correctly.

## 0.3.2

### Patch Changes

- 250f339: Serve index file as an asset in h3.

## 0.3.1

### Patch Changes

- fe3fefb: Fix outputting of HTML via h3 being over-escaped.

## 0.3.0

### Minor Changes

- 71791a9: Migrate the CLI to typescript and clean up processor/shared types.
- 053018f: Add markdown output to the CLI.

## 0.2.0

### Minor Changes

- 8b25918: Rework the CLI to behave more like a CLI.

## 0.1.2

### Patch Changes

- bf77e27: Fix the scrolling of left/right and lower the severity of regular warm ups.

## 0.1.1

### Patch Changes

- e6800c8: Fix publishing to be public.

## 0.1.0

### Minor Changes

- 89aede0: Add messaging for state changes and extract shared utils.

## 0.0.0

### Patch Changes

- 9ac89a9: Bundles the shared, processor and app packages into cli.
- b1c85be: Add more diagnostic notices and lower severity of unactionable diagnostics.
