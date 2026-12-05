# Golden cases

Each folder holds one case made by running the original `l5x-linter` (Python 3.14) on its synthetic input.

- `input.L5X`, and `rules.json` when the case uses a rules file: the inputs.
- `args.json`: the arguments given to the command line. The command runs in the case folder.
- `expected.out`: the standard output of the original (LF line ends).
- `expected.code`: the exit code of the original.

Cases 01 to 07 and 15 use the sample files of the original (clean, planted defects, DTD refused).
Cases 08 to 13 use `edge1.L5X`, an extra synthetic file made for this port and run through the original.
It covers alias chains, shadowed tags, multi-line ST comments, strings in ST, a name that is not ASCII,
unknown and untyped routine types, rule overrides, a coverage value of 6.25 (Python rounds it to 6.2),
and a partial export. Case 14 is the rule table.
The tests run the port on each case and compare the output and the exit code with the expected files.
