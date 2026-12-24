# Patterns Go and Blood refuse in other words

[Blood's regex beside Go's RE2](blood-regex.md) says how this list was made. `internal/spec/schema`'s `pattern_tests.blood` holds Blood's side of each.

Every pattern both refuse is refused in other words: no refusal of the survey reads the same on the two sides.

| Pattern | Go's why | Blood's why |
| ------- | -------- | ----------- |
| `\x{110000}` | `` invalid escape sequence: `\x{110000` `` | `` hex escape names a scalar past U+10FFFF: `110000` `` |
| `\x4` | `` invalid escape sequence: `\x4` `` | `` hex escape needs 2 hexadecimal digits: `4` `` |
| `\8` | `` invalid escape sequence: `\8` `` | `` an unknown escape: `\8` `` |
| `\C` | `` invalid escape sequence: `\C` `` | `` an unknown escape: `\C` `` |
| `\Z` | `` invalid escape sequence: `\Z` `` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\Z` `` |
| `\G` | `` invalid escape sequence: `\G` `` | `` an unknown escape: `\G` `` |
| `\R` | `` invalid escape sequence: `\R` `` | `` an unknown escape: `\R` `` |
| `\K` | `` invalid escape sequence: `\K` `` | `` an unknown escape: `\K` `` |
| `\h` | `` invalid escape sequence: `\h` `` | `` an unknown escape: `\h` `` |
| `\e` | `` invalid escape sequence: `\e` `` | `` an unknown escape: `\e` `` |
| `\cA` | `` invalid escape sequence: `\c` `` | `` an unknown escape: `\c` `` |
| `\N{LATIN SMALL LETTER A}` | `` invalid escape sequence: `\N` `` | `` an unknown escape: `\N` `` |
| `\X` | `` invalid escape sequence: `\X` `` | `` an unknown escape: `\X` `` |
| `\p{Foo}` | `` invalid character class range: `\p{Foo}` `` | `` no Unicode property or script is called that: `\p{Foo}` `` |
| `[z-a]` | `` invalid character class range: `z-a` `` | `` a class range needs one scalar on each side, in order: `-a` `` |
| `[[:foo:]]` | `` invalid character class range: `[:foo:]` `` | `` unknown POSIX character class: `[:foo:]` `` |
| `[a-\d]` | `` invalid escape sequence: `\d` `` | `` a class range needs one scalar on each side, in order: `-\d` `` |
| `[a` | `` missing closing ]: `[a` `` | `` an unclosed character class: `[a` `` |
| `[a-` | `` missing closing ]: `[a-` `` | `` an unclosed character class: `[a-` `` |
| `[]` | `` missing closing ]: `[]` `` | `` an unclosed character class: `[]` `` |
| `[^]` | `` missing closing ]: `[^]` `` | `` an unclosed character class: `[^]` `` |
| `[\Q]\E]` | `` invalid escape sequence: `\Q` `` | `` an unknown escape: `\Q` `` |
| `[\b]` | `` invalid escape sequence: `\b` `` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\b` `` |
| `(?'n'a)` | `` invalid or unsupported Perl syntax: `(?'` `` | `` an unknown group prefix is refused: `(?'` `` |
| `(?P<>a)` | `` invalid named capture: `(?P<>` `` | `` a capture group name may not be empty: `(?P<>` `` |
| `(?P<a-b>a)` | `` invalid named capture: `(?P<a-b>` `` | `` invalid capture group name: `a-b` `` |
| `(?P=n)` | `` invalid or unsupported Perl syntax: `(?P` `` | `` only `(?P<name>...)` is supported here: `(?P=` `` |
| `(?#comment)` | `` invalid or unsupported Perl syntax: `(?#` `` | `` an unknown group prefix is refused: `(?#` `` |
| `(?=a)` | `` invalid or unsupported Perl syntax: `(?=` `` | `` `(?=...)` is refused; only `(?!X)` with one symbol: `(?=` `` |
| `(?<=a)` | `` invalid named capture: `(?<=a)` `` | `` lookbehind is refused: `(?<=` `` |
| `(?<!a)` | `` invalid named capture: `(?<!a)` `` | `` lookbehind is refused: `(?<!` `` |
| `(?>a)` | `` invalid or unsupported Perl syntax: `(?>` `` | `` an unknown group prefix is refused: `(?>` `` |
| `(?\|a)` | `` invalid or unsupported Perl syntax: `(?\|` `` | `` an unknown group prefix is refused: `(?\|` `` |
| `(a` | `` missing closing ): `(a` `` | `` a group needs `)`: `(a` `` |
| `a)` | `` unexpected ): `a)` `` | `` an unmatched `)`: `)` `` |
| `(?-)a` | `` invalid or unsupported Perl syntax: `(?-)` `` | `` dangling flag negation `-`: `-` `` |
| `(?i-)a` | `` invalid or unsupported Perl syntax: `(?i-)` `` | `` dangling flag negation `-`: `-` `` |
| `(?q)a` | `` invalid or unsupported Perl syntax: `(?q` `` | `` an unknown group prefix is refused: `(?q` `` |
| `(?i` | `` invalid or unsupported Perl syntax: `(?i` `` | `` only `i`, `m`, `R`, `s`, `u`, `x` and `U` are flags here `` |
| `a{3,2}` | `` invalid repeat count: `{3,2}` `` | `` a repetition bound ends before it starts: `{3,2}` `` |
| `*a` | `` missing argument to repetition operator: `*` `` | `` a repetition has nothing before it to repeat: `*` `` |
| `+a` | `` missing argument to repetition operator: `+` `` | `` a repetition has nothing before it to repeat: `+` `` |
| `?a` | `` missing argument to repetition operator: `?` `` | `` a repetition has nothing before it to repeat: `?` `` |
| `{2}` | `` missing argument to repetition operator: `{2}` `` | `` a repetition bound has nothing before it to repeat: `{` `` |
| `\` | `` trailing backslash at end of expression: `` `` | `` an unknown escape: `\` `` |
| `a\` | `` trailing backslash at end of expression: `` `` | `` an unknown escape: `\` `` |
| `\1` | `` invalid escape sequence: `\1` `` | `` an unknown escape: `\1` `` |
| `(a)\1` | `` invalid escape sequence: `\1` `` | `` an unknown escape: `\1` `` |
| `\k<n>` | `` invalid escape sequence: `\k` `` | `` an unknown escape: `\k` `` |
| `\g1` | `` invalid escape sequence: `\g` `` | `` an unknown escape: `\g` `` |
| `\i` | `` invalid escape sequence: `\i` `` | `` an unknown escape: `\i` `` |
| `\y` | `` invalid escape sequence: `\y` `` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\y` `` |
| `^(?=a)` | `` invalid or unsupported Perl syntax: `(?=` `` | `` `(?=...)` is refused; only `(?!X)` with one symbol: `(?=` `` |
| `(` | `` missing closing ): `(` `` | `` a group needs `)`: `(` `` |
| `(?x)[ ]` | `` invalid or unsupported Perl syntax: `(?x` `` | `` an unclosed character class: `[ ]` `` |
| `(?flags)` | `` invalid or unsupported Perl syntax: `(?f` `` | `` an unknown group prefix is refused: `(?f` `` |
| `\p{Chisoi}` | `` invalid character class range: `\p{Chisoi}` `` | `` no Unicode property or script is called that: `\p{Chisoi}` `` |
| `\p{Unknown}` | `` invalid character class range: `\p{Unknown}` `` | `` no Unicode property or script is called that: `\p{Unknown}` `` |
| `\p{Word}` | `` invalid character class range: `\p{Word}` `` | `` no Unicode property or script is called that: `\p{Word}` `` |
| `\p{}` | `` invalid character class range: `\p{}` `` | `` no Unicode property or script is called that: `\p{}` `` |
| `\p` | `` invalid character class range: `\p` `` | `` a property is a single letter or `{name}`: `\p` `` |
| `\p{L` | `` invalid character class range: `\p{L` `` | `` a property needs `}`: `\p{L` `` |
| `\pé` | `` invalid character class range: `\pé` `` | `` a property is a single letter or `{name}`: `\p` `` |
| `\P` | `` invalid character class range: `\P` `` | `` a property is a single letter or `{name}`: `\P` `` |
| `\p{InGreek}` | `` invalid character class range: `\p{InGreek}` `` | `` no Unicode property or script is called that: `\p{InGreek}` `` |
| `[\B]` | `` invalid escape sequence: `\B` `` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\B` `` |
| `[[:ALPHA:]]` | `` invalid character class range: `[:ALPHA:]` `` | `` unknown POSIX character class: `[:ALPHA:]` `` |
| `[[:alpha:]` | `` missing closing ]: `[[:alpha:]` `` | `` an unclosed character class: `[[:alpha:]` `` |
| `[\e]` | `` invalid escape sequence: `\e` `` | `` an unknown escape: `\e` `` |
| `\x{}` | `` invalid escape sequence: `\x{}` `` | `` braced hex escape needs one or more hexadecimal digits: `}` `` |
| `\xg` | `` invalid escape sequence: `\xg` `` | `` hex escape needs 2 hexadecimal digits: `g` `` |
| `\x{41` | `` invalid escape sequence: `\x{41` `` | `` braced hex escape needs one or more hexadecimal digits: `41` `` |
| `\o{101}` | `` invalid escape sequence: `\o` `` | `` an unknown escape: `\o` `` |
| `\é` | `` invalid escape sequence: `\é` `` | `` an unknown escape: `\é` `` |
| `\E` | `` invalid escape sequence: `\E` `` | `` an unknown escape: `\E` `` |
| `\l` | `` invalid escape sequence: `\l` `` | `` an unknown escape: `\l` `` |
| `\L` | `` invalid escape sequence: `\L` `` | `` an unknown escape: `\L` `` |
| `\u` | `` invalid escape sequence: `\u` `` | `hex escape needs 4 hexadecimal digits` |
| `\U` | `` invalid escape sequence: `\U` `` | `hex escape needs 8 hexadecimal digits` |
| `\j` | `` invalid escape sequence: `\j` `` | `` an unknown escape: `\j` `` |
| `\m` | `` invalid escape sequence: `\m` `` | `` an unknown escape: `\m` `` |
| `\o` | `` invalid escape sequence: `\o` `` | `` an unknown escape: `\o` `` |
| `\q` | `` invalid escape sequence: `\q` `` | `` an unknown escape: `\q` `` |
| `\H` | `` invalid escape sequence: `\H` `` | `` an unknown escape: `\H` `` |
| `\V` | `` invalid escape sequence: `\V` `` | `` an unknown escape: `\V` `` |
| `\O` | `` invalid escape sequence: `\O` `` | `` an unknown escape: `\O` `` |
| `\T` | `` invalid escape sequence: `\T` `` | `` an unknown escape: `\T` `` |
| `\Y` | `` invalid escape sequence: `\Y` `` | `` this escape is refused; only classes, `$` and `(?!X)` are read: `\Y` `` |
| `\F` | `` invalid escape sequence: `\F` `` | `` an unknown escape: `\F` `` |
| `\I` | `` invalid escape sequence: `\I` `` | `` an unknown escape: `\I` `` |
| `\J` | `` invalid escape sequence: `\J` `` | `` an unknown escape: `\J` `` |
| `\M` | `` invalid escape sequence: `\M` `` | `` an unknown escape: `\M` `` |
| `\x{-1}` | `` invalid escape sequence: `\x{-` `` | `` braced hex escape needs one or more hexadecimal digits: `-` `` |
| `\x{ 41}` | `` invalid escape sequence: `\x{ ` `` | `` braced hex escape needs one or more hexadecimal digits: ` ` `` |
| `\X{41}` | `` invalid escape sequence: `\X` `` | `` an unknown escape: `\X` `` |
| `\x{110000}a` | `` invalid escape sequence: `\x{110000` `` | `` hex escape names a scalar past U+10FFFF: `110000` `` |
| `(?<>a)` | `` invalid named capture: `(?<>` `` | `` a capture group name may not be empty: `(?<>` `` |
| `(?<n` | `` invalid named capture: `(?<n` `` | `` a capture group name needs `>`: `(?<n` `` |
| `(?P<n` | `` invalid named capture: `(?P<n` `` | `` a capture group name needs `>`: `(?P<n` `` |
| `(?P<n>` | `` missing closing ): `(?P<n>` `` | `` a group needs `)`: `(?P<n>` `` |
| `(?P<n>a` | `` missing closing ): `(?P<n>a` `` | `` a group needs `)`: `(?P<n>a` `` |
| `(?P<a b>a)` | `` invalid named capture: `(?P<a b>` `` | `` invalid capture group name: `a b` `` |
| `a(?!bc)` | `` invalid or unsupported Perl syntax: `(?!` `` | `` an assertion may name one class or scalar, no more: `(?!bc)` `` |
| `(?!)` | `` invalid or unsupported Perl syntax: `(?!` `` | `` an assertion may name one class or scalar, no more: `(?!)` `` |
| `(?!a\|b)` | `` invalid or unsupported Perl syntax: `(?!` `` | `` an assertion may name one class or scalar, no more: `(?!a\|b)` `` |
| `(?<=a)b` | `` invalid named capture: `(?<=a)b` `` | `` lookbehind is refused: `(?<=` `` |
| `(?<!a)b` | `` invalid named capture: `(?<!a)b` `` | `` lookbehind is refused: `(?<!` `` |
| `\g{1}` | `` invalid escape sequence: `\g` `` | `` an unknown escape: `\g` `` |
| `(a)\2` | `` invalid escape sequence: `\2` `` | `` an unknown escape: `\2` `` |
| `(?1)` | `` invalid or unsupported Perl syntax: `(?1` `` | `` an unknown group prefix is refused: `(?1` `` |
| `(?&n)` | `` invalid or unsupported Perl syntax: `(?&` `` | `` an unknown group prefix is refused: `(?&` `` |
| `(?P>n)` | `` invalid or unsupported Perl syntax: `(?P` `` | `` only `(?P<name>...)` is supported here: `(?P>` `` |
| `(?C)` | `` invalid or unsupported Perl syntax: `(?C` `` | `` an unknown group prefix is refused: `(?C` `` |
| `(*FAIL)` | `` missing argument to repetition operator: `*` `` | `` a repetition has nothing before it to repeat: `*` `` |
| `(*UTF8)` | `` missing argument to repetition operator: `*` `` | `` a repetition has nothing before it to repeat: `*` `` |
| `(?#x)a` | `` invalid or unsupported Perl syntax: `(?#` `` | `` an unknown group prefix is refused: `(?#` `` |
| `(*ACCEPT)` | `` missing argument to repetition operator: `*` `` | `` a repetition has nothing before it to repeat: `*` `` |
| `(?+1)` | `` invalid or unsupported Perl syntax: `(?+` `` | `` an unknown group prefix is refused: `(?+` `` |
| `(?-1)` | `` invalid or unsupported Perl syntax: `(?-1` `` | `` only `i`, `m`, `R`, `s`, `u`, `x` and `U` are flags here: `1` `` |
| `(?(1)a\|b)` | `` invalid or unsupported Perl syntax: `(?(` `` | `` an unknown group prefix is refused: `(?(` `` |
| `(?~a)` | `` invalid or unsupported Perl syntax: `(?~` `` | `` an unknown group prefix is refused: `(?~` `` |
| `(?^)a` | `` invalid or unsupported Perl syntax: `(?^` `` | `` an unknown group prefix is refused: `(?^` `` |
| `(?^i)a` | `` invalid or unsupported Perl syntax: `(?^` `` | `` an unknown group prefix is refused: `(?^` `` |
| `(?a)a` | `` invalid or unsupported Perl syntax: `(?a` `` | `` an unknown group prefix is refused: `(?a` `` |
| `(?d)a` | `` invalid or unsupported Perl syntax: `(?d` `` | `` an unknown group prefix is refused: `(?d` `` |
| `(?l)a` | `` invalid or unsupported Perl syntax: `(?l` `` | `` an unknown group prefix is refused: `(?l` `` |
| `(?n)a` | `` invalid or unsupported Perl syntax: `(?n` `` | `` an unknown group prefix is refused: `(?n` `` |
| `(?J)a` | `` invalid or unsupported Perl syntax: `(?J` `` | `` an unknown group prefix is refused: `(?J` `` |
| `(?X)a` | `` invalid or unsupported Perl syntax: `(?X` `` | `` an unknown group prefix is refused: `(?X` `` |
| `(?xx)a` | `` invalid or unsupported Perl syntax: `(?x` `` | `` duplicate flag: `x` `` |
| `\u004` | `` invalid escape sequence: `\u` `` | `` hex escape needs 4 hexadecimal digits: `004` `` |
| `\u{110000}` | `` invalid escape sequence: `\u` `` | `` hex escape names a scalar past U+10FFFF: `110000` `` |
| `\U00110000` | `` invalid escape sequence: `\U` `` | `` hex escape names a scalar past U+10FFFF: `00110000` `` |
| `(?x-x)a` | `` invalid or unsupported Perl syntax: `(?x` `` | `` duplicate flag: `x` `` |
| `(?-i-s)a` | `` invalid or unsupported Perl syntax: `(?-i-` `` | `` flag negation `-` may appear only once: `-` `` |
| `(?i-s-m)a` | `` invalid or unsupported Perl syntax: `(?i-s-` `` | `` flag negation `-` may appear only once: `-` `` |
| `\7` | `` invalid escape sequence: `\7` `` | `` an unknown escape: `\7` `` |
| `\9` | `` invalid escape sequence: `\9` `` | `` an unknown escape: `\9` `` |
| `[\1]` | `` invalid escape sequence: `\1` `` | `` an unknown escape: `\1` `` |
| `[\7]` | `` invalid escape sequence: `\7` `` | `` an unknown escape: `\7` `` |
| `[a-[:alpha:]]` | `` invalid character class range: `a-[` `` | `` a class range needs one scalar on each side, in order: `-[:alpha:]` `` |
| 1000 or more nested capturing groups | `expression nests too deeply: \`<the pattern>\`` | `groups nest too deep: \`(\`` |

