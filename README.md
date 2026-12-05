# l5x-linter-js

[![ci](https://github.com/andrew-myers-collab/l5x-linter-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/l5x-linter-js/actions/workflows/ci.yml)

A PLC project export can hold tags that nothing uses, names that break the site rules, alarms with no operator text, and logic with no comments. Usually nobody sees these until a code review or a fault on the floor. `l5x-linter-js` reads an L5X (XML) controller project export, builds a model of its tags, programs, routines, rungs, and alarms, and reports each finding with a rule ID, a location, and a severity. It is a JavaScript port of `l5x-linter` (Python), with the same rules and the same results on the same data. It is a static checker for the rules listed below only. It does not prove that logic is correct and does not claim conformance to any standard.

## Quick start
Node 20 or later (tested with 22). No dependencies, no install step.

```
node bin/cli.js demo
node bin/cli.js check samples/demo_line.L5X --rules samples/rules.json
node --test
```

Commands:

```
node bin/cli.js check FILE.L5X [--rules RULES.json] [--format text|json] [--min-severity info|warning|error] [--enable L5X034]
node bin/cli.js stats FILE.L5X [--format text|json]
node bin/cli.js rules
node bin/cli.js demo
```

Exit codes for `check`: 0 = no warning or error; 1 = at least one warning or error; 2 = usage error or file not readable as L5X (L5X090). `stats` gives 0, or 2 on L5X090. `rules` and `demo` give 0.

## Rules

| ID | Severity | Rule |
|---|---|---|
| L5X001 | warning | Tag never referenced in any routine of its scope, and `ExternalAccess` is `None` or absent. |
| L5X002 | info | As L5X001, but `ExternalAccess` is `Read/Write` or `Read Only`, or the tag is an alarm, `Produced`, or `Consumed`. |
| L5X010 | warning | Name does not match the regex for its kind (tag, program, routine). |
| L5X011 | error | Name is longer than `max_length` (default 40). |
| L5X012 | error | Two names in one scope differ only by case. |
| L5X020 | error | ALARM_DIGITAL with no `DM` text; ALARM_ANALOG with an enabled limit and no text for it. |
| L5X030 | warning | Routine has no description. |
| L5X031 | warning | RLL rung has no comment. |
| L5X032 | warning | Routine comment coverage is below `min_rung_comment_pct` (default 50). |
| L5X033 | warning | Program has no description. |
| L5X034 | info | Tag has no description. Off by default; turn on with `--enable L5X034`. |
| L5X040 | error | Alias whose `AliasFor` base tag does not exist in scope. |
| L5X041 | error | Operand in logic that is not a declared tag in scope, an AOI name, or a data type name. |
| L5X090 | error | Not readable as an L5X controller project (bad XML, DTD present, wrong root, wrong `TargetType`, over 50 MB). Exit 2. |
| L5X091 | info | Routine of type SFC or an unknown type; its references are not read. |

Coverage % = commented rungs (or commented ST lines) / all rungs (or lines) x 100, rounded to one decimal place. A routine with 0 rungs or lines shows `n/a` and never fires L5X032. The naming rules file is a JSON object with the keys `tag`, `program`, `routine` (regex), `max_length`, and `min_rung_comment_pct`; missing keys use the defaults (see `samples/rules.json`).

## Sample output
`node bin/cli.js check samples/demo_line.L5X --rules samples/rules.json` (exit code 1):

```
L5X001 warning  Packaging/Local_Count  tag is never referenced in logic
L5X001 warning  Spare_Bool  tag is never referenced in logic
L5X002 info     HMI_Setpoint  tag is not referenced in logic (external use possible)
L5X010 warning  Motor__Speed  name does not match the tag naming rule
L5X010 warning  tank_temp  name does not match the tag naming rule
L5X011 error    Conveyor_Infeed_Photo_Eye_Block_Delay_Tmr  name has 41 characters; limit is 40
L5X012 error    LINE_SPEED  name differs only by case from 'Line_Speed'
L5X020 error    Low_Flow_Alm  digital alarm has no DM message text
L5X020 error    Tank_Level_Alm/H  analog limit H is enabled but has no message text
L5X030 warning  MainProgram/Conveyor  routine has no description
L5X031 warning  MainProgram/Conveyor rung 1  rung has no comment
L5X031 warning  MainProgram/Conveyor rung 2  rung has no comment
L5X031 warning  MainProgram/Conveyor rung 3  rung has no comment
L5X031 warning  MainProgram/MainRoutine rung 2  rung has no comment
L5X031 warning  MainProgram/MainRoutine rung 5  rung has no comment
L5X032 warning  MainProgram/Conveyor  comment coverage 25.0% is below 50%
L5X033 warning  Packaging  program has no description
L5X040 error    Bad_Alias  alias target 'Missing_Tag' does not exist in scope
L5X041 error    MainProgram/Conveyor rung 2  operand 'Ghost_Tag' is not a declared tag
L5X091 info     MainProgram/Sequence  SFC routine not analyzed; L5X001 results may be incomplete
findings: 6 error, 12 warning, 2 info
routines not analyzed: 1 (SFC)
```

`node bin/cli.js stats samples/demo_line.L5X`:

```
routine                  type  count  commented  coverage
MainProgram/MainRoutine  RLL   6      4          66.7%
MainProgram/Conveyor     RLL   4      1          25.0%
MainProgram/Calc         ST    5      3          60.0%
MainProgram/Blend        FBD   0      0          n/a
MainProgram/Sequence     SFC   0      0          n/a
Packaging/Pack_Main      RLL   1      1          100.0%
```

`samples/clean.L5X` gives no findings and exit 0. `samples/bad_dtd.L5X` gives L5X090 and exit 2.

## Design notes
- CommonJS, no dependencies. The model is plain objects; findings are plain objects sorted by rule ID, then by location (numbers in natural order).
- `src/xml.js` is a small XML reader for the L5X subset (elements, attributes, text, CDATA, comments, the five standard entities, character references). Node has no built-in XML parser, so the port reads the file itself. It has no DTD or entity support: any `<!DOCTYPE` or `<!ENTITY` makes the tool refuse the file, which blocks entity-expansion attacks.
- Operand extraction uses one token regex: radix literals, numbers, then identifiers. An identifier before `(` is an instruction; an identifier after `.` is a member. For ST, comments and string literals are removed over the whole routine first, then the IEC 61131-3 keywords are skipped.
- Scope: names compare case-insensitively; a program tag shadows a controller tag; a reference to an alias also marks its target as used (up to 5 levels).
- Two helpers keep results equal to the original: coverage rounding uses round-half-even on exact ties (Python `round`), and the JSON writer prints `25.0` and escapes non-ASCII text like Python `json.dumps`.
- The golden tests run the CLI on inputs in `golden/` and compare output and exit code with files made by the original.

## Differences from the original
- `tools/gen_samples.py` (the sample generator) is not ported. The sample files are copied into `samples/`.
- Added command `demo`: it runs `check` on the clean and demo samples and `stats` on the demo sample, prints the summary lines, and exits 0.
- XML parse error text (the part after `bad XML:` in L5X090) differs, because the parser is different. The rule ID and exit code are the same.
- The XML reader ignores XML namespaces and reads UTF-8 and UTF-16 (with byte order mark) only. Other declared encodings are not converted.
- Command-line parsing is hand written. Error text on standard error differs from Python argparse; the exit code (2) is the same. Abbreviated option names and `-h` per command are not supported.
- The naming regexes use JavaScript syntax. Python-only syntax (for example `(?P<name>...)`) is refused with exit 2. A `max_length` written as `40.0` is accepted, as JSON does not tell it from `40`.
- No HTML, SVG, or web output exists in the original; nothing was left out for that reason.

## Limits
- SFC routines and unknown routine types are counted (L5X091) but not read. A tag used only there shows as unused.
- Add-on instruction internals are not linted. AOI names are only accepted as operands.
- HMI, SCADA, and other external use is not visible. That is why tags with external access go to L5X002 (info) instead of L5X001.
- Partial exports (`TargetType` other than `Controller`) and L5K files are refused.
- Operands that are not tags are reported by L5X041 as the rule defines it. This includes a routine name used as a `JSR` operand, I/O module paths such as `Local:1:I.Data`, and ST time literals such as `T#5s`.
- The tool does not check instruction semantics, rung logic, or the vendor XSD. It does not write or change L5X files and does not connect to a controller or vendor software.

All data is synthetic. L5X is a vendor export format; this project is not affiliated with any vendor.

## License

MIT. See [LICENSE](LICENSE).
