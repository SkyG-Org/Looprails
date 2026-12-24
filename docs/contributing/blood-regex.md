# Blood's regex beside Go's RE2

LRP-0031 makes `pattern` and the names of `patternProperties` RE2, which Go's `regexp` reads. `internal/spec/schema` reads them with the vendored `regex` instead, by the owner's decision of 2026-12-23, so a pattern can load, match and fail otherwise than in Go. These pages list every difference, the input of the LRP that must specify the change before the cutover. [Where Blood differs from Go](blood-porting.md#where-blood-differs-from-go) says how the port reads a pattern.

## How the lists were made

A survey ran Go 1.27's `regexp` and the port's `parse` and `check` side by side:

- over 756 patterns of RE2's syntax, its errors and other dialects' syntax, each against 212 subjects;
- over every scalar, for 254 classes, properties and scripts, each alone in `^(?:…)$`;
- over the 3,097 scalars with case, each `(?i)` against all the others.

The lists are every difference it found. `pattern_tests.blood` of `internal/spec/schema` holds Blood's side of each, so a change to `regex` that moves one fails it.

| Page | Lists |
| ---- | ----- |
| This page | The patterns one reads and the other refuses |
| [Patterns Go and Blood refuse in other words](blood-regex-errors.md) | The patterns both refuse, with each why |
| [Patterns Go and Blood read alike and match otherwise](blood-regex-matches.md) | The patterns both read that match other subjects, and the Unicode tables |

## Patterns Go reads and Blood refuses

| Pattern | Blood's why |
| ------- | ----------- |
| `\101` | `` an unknown escape: `\1` `` |
| `\Q.*\E` | `` an unknown escape: `\Q` `` |
| `\Qab` | `` an unknown escape: `\Q` `` |
| `[\w-z]` | `` a class range needs one scalar on each side, in order: `-` `` |
| `(?P<n>a)(?P<n>b)` | `` duplicate capture group name: `n` `` |
| `(?P<1>a)` | `` invalid capture group name: `1` `` |
| `(?)` | `` an unknown group prefix is refused: `(?)` `` |
| `(?ii)a` | `` duplicate flag: `i` `` |
| `(?i-i)a` | `` duplicate flag: `i` `` |
| `a{,3}` | `` a repetition bound needs a number: `{,` `` |
| `a{` | `` a repetition bound needs `}`: `{` `` |
| `a{x}` | `` a repetition bound needs `}`: `{` `` |
| `a{1,2` | `` a repetition bound needs `}`: `{1,2` `` |
| `(?s-s).` | `` duplicate flag: `s` `` |
| `\p{Cs}` | `` no Unicode property or script is called that: `\p{Cs}` `` |
| `\p{Sidetic}` | `` no Unicode property or script is called that: `\p{Sidetic}` `` |
| `\p{Tolong_Siki}` | `` no Unicode property or script is called that: `\p{Tolong_Siki}` `` |
| `\p{Beria_Erfe}` | `` no Unicode property or script is called that: `\p{Beria_Erfe}` `` |
| `\p{Tai_Yo}` | `` no Unicode property or script is called that: `\p{Tai_Yo}` `` |
| `[a[]` | `` an unclosed character class: `[]` `` |
| `[[]` | `` an unclosed character class: `[]` `` |
| `[a[b]` | `` an unclosed character class: `[a[b]` `` |
| `[\d-z]` | `` a class range needs one scalar on each side, in order: `-` `` |
| `[\101]` | `` an unknown escape: `\1` `` |
| `[\<]` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\<` `` |
| `[[]]` | `` an unclosed character class: `[[]]` `` |
| `[[]a]` | `` an unclosed character class: `[[]a]` `` |
| `\177` | `` an unknown escape: `\1` `` |
| `\400` | `` an unknown escape: `\4` `` |
| `\x{D800}` | `` hex escape names a UTF-16 surrogate: `D800}` `` |
| `\Q` | `` an unknown escape: `\Q` `` |
| `(?<1>a)` | `` invalid capture group name: `1` `` |
| `(?P<n>a)(?<n>b)` | `` duplicate capture group name: `n` `` |
| `(?P<n>a)\|(?P<n>b)` | `` duplicate capture group name: `n` `` |
| `a{,}` | `` a repetition bound needs a number: `{,` `` |
| `a{2,3,4}` | `` a repetition bound needs `}`: `{2,3` `` |
| `a{,0}` | `` a repetition bound needs a number: `{,` `` |
| `a{-1}` | `` a repetition bound needs `}`: `{` `` |
| `a{1.5}` | `` a repetition bound needs `}`: `{1` `` |
| `x{}` | `` a repetition bound needs a number: `{}` `` |
| `{` | `` a repetition bound has nothing before it to repeat: `{` `` |
| `{a}` | `` a repetition bound has nothing before it to repeat: `{` `` |
| `{,}` | `` a repetition bound has nothing before it to repeat: `{` `` |
| `{1` | `` a repetition bound has nothing before it to repeat: `{` `` |
| `a{{1}` | `` a repetition bound needs `}`: `{` `` |
| `(?m-m)a` | `` duplicate flag: `m` `` |
| `(?U-U)a` | `` duplicate flag: `U` `` |
| `(?is-i)a` | `` duplicate flag: `i` `` |
| `\10` | `` an unknown escape: `\1` `` |
| `\12` | `` an unknown escape: `\1` `` |
| `\377` | `` an unknown escape: `\3` `` |
| `\378` | `` an unknown escape: `\3` `` |
| `\3777` | `` an unknown escape: `\3` `` |
| `[\10]` | `` an unknown escape: `\1` `` |
| `(?<n>a)(?P<n>b)` | `` duplicate capture group name: `n` `` |
| `[x[]` | `` an unclosed character class: `[]` `` |
| `[[x]` | `` an unclosed character class: `[[x]` `` |
| `((((((((((((((((((((((((((((((((a))))))))))))))))))))))))))))))))` | `` groups nest too deep: `(` `` |
| `(((((((((((((((((((((((((((((((((a)))))))))))))))))))))))))))))))))` | `` groups nest too deep: `(` `` |
| `[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[a]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]` | `` character classes nest too deep: `[` `` |
| 32 to 999 nested groups, capturing or not, such as `((…(a)…))` | `groups nest too deep: \`(\`` |
| 1000 or more nested non-capturing groups, `(?:(?:…a…))`, which Go reads at any depth | `groups nest too deep: \`(\`` |
| 33 or more nested classes, `[[…[a]…]]`, which Go reads as one class and then `]`s | `character classes nest too deep: \`[\`` |
| 16385 or more capture groups | `a pattern may name at most 16384 capture groups: \`(\`` |
| 16385 or more distinct atoms, such as 16385 alternatives of one CJK scalar each | `a pattern may name at most 16384 distinct atoms: \`<the alternatives>\`` |
| A pattern of more than 1048576 bytes | `a pattern may be at most 1048576 bytes: \`a\`` |

## Patterns Blood reads and Go refuses

| Pattern | Go's why |
| ------- | -------- |
| `\U00000041` | `` invalid escape sequence: `\U` `` |
| `\p{Alphabetic}` | `` invalid character class range: `\p{Alphabetic}` `` |
| `\p{Emoji}` | `` invalid character class range: `\p{Emoji}` `` |
| `\p{IsGreek}` | `` invalid character class range: `\p{IsGreek}` `` |
| `\p{L&}` | `` invalid character class range: `\p{L&}` `` |
| `\p{Script=Greek}` | `` invalid character class range: `\p{Script=Greek}` `` |
| `\p{gc=L}` | `` invalid character class range: `\p{gc=L}` `` |
| `[a--b]` | `` invalid character class range: `a--` `` |
| `(?!a)` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?x)a b` | `` invalid or unsupported Perl syntax: `(?x` `` |
| `(?u)a` | `` invalid or unsupported Perl syntax: `(?u` `` |
| `(?-u)a` | `` invalid or unsupported Perl syntax: `(?-u` `` |
| `(?R)a` | `` invalid or unsupported Perl syntax: `(?R` `` |
| `a{1001}` | `` invalid repeat count: `{1001}` `` |
| `a{2}{3}` | `` invalid nested repetition operator: `{2}{3}` `` |
| `a**` | `` invalid nested repetition operator: `**` `` |
| `a*+` | `` invalid nested repetition operator: `*+` `` |
| `a++` | `` invalid nested repetition operator: `++` `` |
| `a?+` | `` invalid nested repetition operator: `?+` `` |
| `a{2}+` | `` invalid nested repetition operator: `{2}+` `` |
| `a*?*` | `` invalid nested repetition operator: `*?*` `` |
| `(?:a{1000}){1000}` | `` invalid repeat count: `{1000}` `` |
| `(?:a{100}){100}` | `` invalid repeat count: `{100}` `` |
| `x(?!y)` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?x) a` | `` invalid or unsupported Perl syntax: `(?x` `` |
| `(?x)a#b` | `` invalid or unsupported Perl syntax: `(?x` `` |
| `(?x)a\ b` | `` invalid or unsupported Perl syntax: `(?x` `` |
| `(?x)a{2 }` | `` invalid or unsupported Perl syntax: `(?x` `` |
| `(?R).` | `` invalid or unsupported Perl syntax: `(?R` `` |
| `(?mR)a$` | `` invalid or unsupported Perl syntax: `(?mR` `` |
| `\p{Zyyy}` | `` invalid character class range: `\p{Zyyy}` `` |
| `\p{Grek}` | `` invalid character class range: `\p{Grek}` `` |
| `\p{White_Space}` | `` invalid character class range: `\p{White_Space}` `` |
| `\p{Uppercase}` | `` invalid character class range: `\p{Uppercase}` `` |
| `\p{Lowercase}` | `` invalid character class range: `\p{Lowercase}` `` |
| `\p{Age=1.1}` | `` invalid character class range: `\p{Age=1.1}` `` |
| `\p{scx=Greek}` | `` invalid character class range: `\p{scx=Greek}` `` |
| `\p{sc=Greek}` | `` invalid character class range: `\p{sc=Greek}` `` |
| `\p{Script_Extensions=Greek}` | `` invalid character class range: `\p{Script_Extensions=Greek}` `` |
| `\p{General_Category=L}` | `` invalid character class range: `\p{General_Category=L}` `` |
| `\p{Is_Greek}` | `` invalid character class range: `\p{Is_Greek}` `` |
| `[\p{L}--\p{Lu}]` | `` invalid escape sequence: `\p` `` |
| `\u{41}` | `` invalid escape sequence: `\u` `` |
| `(?P<é>a)` | `` invalid named capture: `(?P<é>` `` |
| `(?<é>a)` | `` invalid named capture: `(?<é>` `` |
| `(?P<a.b>a)` | `` invalid named capture: `(?P<a.b>` `` |
| `a{1001,}` | `` invalid repeat count: `{1001,}` `` |
| `a{2,1001}` | `` invalid repeat count: `{2,1001}` `` |
| `a{99999}` | `` invalid repeat count: `{99999}` `` |
| `a{65536}` | `` invalid repeat count: `{65536}` `` |
| `a{1000}{2}` | `` invalid nested repetition operator: `{1000}{2}` `` |
| `(?:(?:a{10}){10}){11}` | `` invalid repeat count: `{11}` `` |
| `(?:a{2}){501}` | `` invalid repeat count: `{501}` `` |
| `a{1000,1001}` | `` invalid repeat count: `{1000,1001}` `` |
| `a+?+` | `` invalid nested repetition operator: `+?+` `` |
| `a??+` | `` invalid nested repetition operator: `??+` `` |
| `a(?![bc])` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?!a)b` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `a(?!b)*` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?!\d)` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?!.)` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?!a)+` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?:(?!a))` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `a(?!b)c` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `(?!a)$` | `` invalid or unsupported Perl syntax: `(?!` `` |
| `\u0041` | `` invalid escape sequence: `\u` `` |
| `\u00e9` | `` invalid escape sequence: `\u` `` |
| `[\u0041]` | `` invalid escape sequence: `\u` `` |
| `\U0010FFFF` | `` invalid escape sequence: `\U` `` |
| `[a--]` | `` invalid character class range: `a--` `` |
| `\p{Latn}` | `` invalid character class range: `\p{Latn}` `` |
| `\p{IsL}` | `` invalid character class range: `\p{IsL}` `` |
| `\p{Is_L}` | `` invalid character class range: `\p{Is_L}` `` |
| `\p{Ital}` | `` invalid character class range: `\p{Ital}` `` |
| `(?R)a.b` | `` invalid or unsupported Perl syntax: `(?R` `` |
| `(?:a*){1}{1}{1}{1}{1}{1}{1}{1}{1}{1}` | `` invalid nested repetition operator: `{1}{1}` `` |

