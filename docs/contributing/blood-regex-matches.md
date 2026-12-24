# Patterns Go and Blood read alike and match otherwise

[Blood's regex beside Go's RE2](blood-regex.md) says how these lists were made. `internal/spec/schema`'s `pattern_tests.blood` holds Blood's side of each.

## The classes and their boundaries

In Go, `\d`, `\s` and `\w` are ASCII: `[0-9]`, `[\t\n\f\r ]` and `[0-9A-Za-z_]`, and `\b` and `\B` are boundaries of that `\w`. In Blood, checked over every scalar:

- `\d` is `\p{Nd}`: 750 more scalars, such as U+0663.
- `\s` is `White_Space`: U+000B, U+0085, U+00A0, U+1680, U+2000 to U+200A, U+2028, U+2029, U+202F, U+205F and U+3000 more.
- `\w` is UTS #18's Perl word, `L | M | Nd | Nl | Pc | Other_Alphabetic | Join_Control`: 144,604 more scalars, such as U+00E9 and U+0300. `\b`, `\B`, `\<` and `\>` are boundaries of it, and `[\w-]`, `(?i)\w` and the rest follow it.
- `\<` and `\>` are the start and end of a word, where Go reads the characters `<` and `>`.
- Inside a class, `&&` is an intersection, `--` a difference and `~~` a symmetric difference, and `[` opens a nested class, also in `[[=a=]]`, `[[.a.]]` and `[[:alpha]]`. Go reads each of those characters as itself.
- `\0` is NUL alone and the digits after it are literal: `\00`, `\012` and `\01` are NUL then `0`, `12` and `1`. Go reads up to three octal digits.
- A repeat bound may have leading zeros and spaces: `a{01}` and `a{ 2}` repeat. Go reads such a bound as the literal text.

Each row has up to six subjects of the survey; "and N more" counts the rest.

| Pattern | Subjects Blood matches and Go does not | Subjects Go matches and Blood does not |
| ------- | -------------------------------------- | -------------------------------------- |
| `\d` | `"\u0663"` | none |
| `\D` | none | `"\u0663"` |
| `\s` | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"` | none |
| `\S` | none | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"` |
| `\w` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `\W` | none | `"\u00e9"`, `"\u00c9"`, `"e\u0301"`, `"a\u00e9"`, `"\u00e9a"`, `"\u03a3"` and 49 more |
| `\b` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `\B` | none | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 37 more |
| `[\d]` | `"\u0663"` | none |
| `[\s]` | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"` | none |
| `^\s$` | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"` | none |
| `\w+` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `\bé` | `"\u00e9"`, `"\u00e9a"`, `"\u00e9\u00e9"` | `"a\u00e9"` |
| `é\b` | `"\u00e9"`, `"a\u00e9"`, `"\u00e9\u00e9"` | `"\u00e9a"` |
| `\<` | `"a"`, `"A"`, `"b"`, `"B"`, `"ab"`, `"ba"` and 139 more | `"<"`, `"<"` |
| `[a&&b]` | none | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 63 more |
| `[[a]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 59 more | none |
| `(?i)\p{Lu}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `(?i)\p{Ll}` | `"\u0295"` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `(?i)\P{Lu}` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\pL` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{L}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Lu}` | none | `"\U00016ea0"` |
| `\p{Ll}` | `"\u0295"` | `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Lo}` | none | `"\u0295"`, `"a\u0295"`, `"\u0295a"` |
| `\p{C}` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\p{Cn}` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\p{LC}` | `"\u0295"` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Latin}` | none | `"\ua7cf"` |
| `\p{^L}` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\P{L}` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\P{^L}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Letter}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Lowercase_Letter}` | `"\u0295"` | `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{L }` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{ L}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{Assigned}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `[\p{L}\d]` | `"\u0663"` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `[^\p{L}]` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `[\pL]` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `[^\pL]` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `[\P{L}]` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `[\p{^L}]` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\ba` | none | `"\u00e9a"`, `"\u0295a"`, `"\u0100a"`, `"\u00ffa"` |
| `a\b` | none | `"a\u00e9"`, `"a\u0300"`, `"a\u0295"`, `"a\u0100"`, `"a\u00ff"` |
| `\B\B` | none | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 37 more |
| `\b\b` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `[[=a=]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `[[.a.]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 62 more | none |
| `[[:alpha]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 64 more | none |
| `[a-z&&[^aeiou]]` | `"b"`, `"ab"`, `"ba"`, `"abc"`, `"a\nb"`, `"x"` and 30 more | `"a]"` |
| `[a~~b]` | none | `"~"`, `"~"` |
| `[\w-]` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `[-\w]` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `[a&&]` | none | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 61 more |
| `[&&a]` | none | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 61 more |
| `[a-z--x]` | none | `"A"`, `"B"`, `"ABC"`, `"x"`, `"1"`, `"0"` and 30 more |
| `[a-z--[x]]` | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 78 more | none |
| `[^\d\s]` | none | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"`, `"\u0663"` |
| `[a-z\d]` | `"\u0663"` | none |
| `[[:alpha:]&&[:upper:]]` | none | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 79 more |
| `[\p{Greek}&&\p{Ll}]` | none | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 103 more |
| `\00` | none | `"\x00"`, `"a\x00"`, `"\x00a"`, `"\x0012"` |
| `\000` | none | `"\x00"`, `"a\x00"`, `"\x000"`, `"\x00a"`, `"\x0012"` |
| `\012` | `"\x0012"` | `"a\nb"`, `"a\n"`, `"\na"`, `"\n"`, `"\r\n"`, `"a\r\n"` and 3 more |
| `\0000` | none | `"\x000"` |
| `\>` | `"a"`, `"A"`, `"b"`, `"B"`, `"ab"`, `"ba"` and 139 more | `">"`, `">"` |
| `a{01}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 59 more | none |
| `a{1,02}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 59 more | none |
| `a{ 2}` | `"aa"`, `"aaa"`, `"aab"`, `"aaaa"` | `"a{ 2}"` |
| `a{2 }` | `"aa"`, `"aaa"`, `"aab"`, `"aaaa"` | none |
| `^\S+$` | none | `"\v"`, `"\u0085"`, `"\u00a0"`, `"\u2028"`, `"\u3000"` |
| `^[\w.-]+$` | `"\u00e9"`, `"\u00c9"`, `"e\u0301"`, `"a\u00e9"`, `"\u00e9a"`, `"\u03a3"` and 49 more | none |
| `a{0001}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `a{1, 2}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `a{1 ,2}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `a{ 1,2}` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `a{00}` | `""`, `"a"`, `"A"`, `"b"`, `"B"`, `"ab"` and 206 more | none |
| `a{0,01}` | `""`, `"a"`, `"A"`, `"b"`, `"B"`, `"ab"` and 206 more | none |
| `\07` | none | `"\a"`, `"a\a"`, `"\aa"` |
| `\01` | `"\x0012"` | `"\x01"`, `"a\x01"`, `"\x01a"` |
| `[\00]` | `"0"`, `"a{01}"`, `"a{1,02}"` | none |
| `[\012]` | `"a1"`, `"1"`, `"\x00"`, `"a{1,2"`, `"{2}"`, `"a{2}"` and 10 more | `"a\nb"`, `"a\n"`, `"\na"`, `"\n"`, `"\r\n"`, `"a\r\n"` and 2 more |
| `[a-z--]` | none | `"-"` |
| `[--a]` | none | `"A"`, `"B"`, `"ABC"`, `"1"`, `"0"`, `"9"` and 32 more |
| `[\w&&a]` | none | `"A"`, `"b"`, `"B"`, `"ABC"`, `"x"`, `"xy"` and 33 more |
| `[a&&&b]` | none | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 63 more |
| `[a~~]` | none | `"~"`, `"~"` |
| `[~~a]` | none | `"~"`, `"~"` |
| `\<a` | `"a"`, `"ab"`, `"aa"`, `"aaa"`, `"abc"`, `"a\nb"` and 50 more | none |
| `a\>` | `"a"`, `"ba"`, `"aa"`, `"aaa"`, `"a\nb"`, `"a\n"` and 41 more | none |
| `[a-z&&b-y]` | none | `"a"`, `"aa"`, `"aaa"`, `"a\n"`, `"\na"`, `"a\r\n"` and 43 more |
| `[^a&&b]` | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 4 more | none |
| `[[a]b]` | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 62 more | none |
| `[a[b]c]` | `"a"`, `"b"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"` and 62 more | none |
| `[\[[a]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |
| `\p{lu}` | none | `"\U00016ea0"` |
| `\p{LU}` | none | `"\U00016ea0"` |
| `\pC` | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"`, `"\ua7cf"` and 2 more | none |
| `\pl` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{L_}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `\p{l}` | none | `"\U00016ea0"`, `"\U00016ebb"`, `"\U00016ebb"`, `"\ua7cf"` |
| `(?i)\x{16EA0}` | none | `"\U00016ebb"`, `"\U00016ebb"`, `"a\U00016ebb"`, `"\U00016ebba"` |
| `(?i)\x{A7CE}` | none | `"\ua7cf"`, `"a\ua7cf"`, `"\ua7cfa"` |
| `\b\w+\b` | `"\u00e9"`, `"\u00c9"`, `"\u03a3"`, `"\u03c3"`, `"\u03c2"`, `"\u212a"` and 39 more | none |
| `^\w+$` | `"\u00e9"`, `"\u00c9"`, `"e\u0301"`, `"a\u00e9"`, `"\u00e9a"`, `"\u03a3"` and 49 more | none |
| `^[^\W]+$` | `"\u00e9"`, `"\u00c9"`, `"e\u0301"`, `"a\u00e9"`, `"\u00e9a"`, `"\u03a3"` and 49 more | none |
| `^\d+$` | `"\u0663"` | none |
| `^\D+$` | none | `"\u0663"` |
| `[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[a]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]` | `"a"`, `"ab"`, `"ba"`, `"aa"`, `"aaa"`, `"abc"` and 60 more | none |

## Unicode 16.0.0 and 17.0.0

Every scalar that Unicode 17.0.0 assigned, or gave another category or script, matches a property by Go's tables and by Blood's otherwise. Below are all the scalars of each property that differ, checked over every scalar.

- A one-letter `\pL` is `\p{L}`, and `\P{…}` and `[^…]` are the complements.
- Blood refuses the scripts 17.0.0 added: `\p{Beria_Erfe}`, `\p{Sidetic}`, `\p{Tai_Yo}` and `\p{Tolong_Siki}`.
- U+0295 is `Ll` in 16.0.0 and `Lo` in 17.0.0.

The scalars 17.0.0 assigned, which Blood's `\p{Cn}` and `\p{C}` match and Go's do not, are these:

- Below U+10000: U+088F, U+0C5C, U+0CDC, U+1ACF–1ADD, U+1AE0–1AEB, U+20C1, U+2B96, U+A7CE–A7CF, U+A7D2, U+A7D4, U+A7F1, U+FBC3–FBD2, U+FD90–FD91, U+FDC8–FDCE.
- From U+10000 to U+1FFFF: U+10940–10959, U+10EC5–10EC7, U+10ED0–10ED8, U+10EFA–10EFB, U+11B60–11B67, U+11DB0–11DDB, U+11DE0–11DE9, U+16EA0–16EB8, U+16EBB–16ED3, U+16FF2–16FF6, U+187F8–187FF, U+18D09–18D1E, U+18D80–18DF2, U+1CCFA–1CCFC, U+1CEBA–1CED0, U+1CEE0–1CEF0, U+1E6C0–1E6DE, U+1E6E0–1E6F5, U+1E6FE–1E6FF, U+1F6D8, U+1F777–1F77A, U+1F8D0–1F8D8, U+1FA54–1FA57, U+1FA8A, U+1FA8E, U+1FAC8, U+1FACD, U+1FAEA, U+1FAEF, U+1FBFA.
- From U+20000: U+2B73A–2B73F, U+2CEA2–2CEAD, U+323B0–33479.

| Property | Scalars only Go's matches | Scalars only Blood's matches |
| -------- | ------------------------- | ---------------------------- |
| `\p{L}` | those of `\p{Lu}`, `\p{Ll}`, `\p{Lm}` and `\p{Lo}`, but U+0295 | none |
| `\p{C}`, `\p{Cn}` | none | the scalars 17.0.0 assigned |
| `\p{LC}` | U+A7CE–A7CF, U+A7D2, U+A7D4, U+16EA0–16EB8, U+16EBB–16ED3 | U+0295 |
| `\p{Lu}` | U+A7CE, U+A7D2, U+A7D4, U+16EA0–16EB8 | none |
| `\p{Ll}` | U+A7CF, U+16EBB–16ED3 | U+0295 |
| `\p{Lm}` | U+A7F1, U+10EC5, U+11DD9, U+16FF2–16FF3, U+1E6FF | none |
| `\p{Lo}` | U+0295, U+088F, U+0C5C, U+0CDC, U+10940–10959, U+10EC6–10EC7, U+11DB0–11DD8, U+11DDA–11DDB, U+187F8–187FF, U+18D09–18D1E, U+18D80–18DF2, U+1E6C0–1E6DE, U+1E6E0–1E6E2, U+1E6E4–1E6E5, U+1E6E7–1E6ED, U+1E6F0–1E6F4, U+1E6FE, U+2B73A–2B73F, U+2CEA2–2CEAD, U+323B0–33479 | none |
| `\p{M}` | U+1ACF–1ADD, U+1AE0–1AEB, U+10EFA–10EFB, U+11B60–11B67, U+1E6E3, U+1E6E6, U+1E6EE–1E6EF, U+1E6F5 | none |
| `\p{Mn}` | U+1ACF–1ADD, U+1AE0–1AEB, U+10EFA–10EFB, U+11B60, U+11B62–11B64, U+11B66, U+1E6E3, U+1E6E6, U+1E6EE–1E6EF, U+1E6F5 | none |
| `\p{Mc}` | U+11B61, U+11B65, U+11B67 | none |
| `\p{N}` | U+11DE0–11DE9, U+16FF4–16FF6 | none |
| `\p{Nd}` | U+11DE0–11DE9 | none |
| `\p{Nl}` | U+16FF4–16FF6 | none |
| `\p{P}` | U+10ED0 | none |
| `\p{Po}` | U+10ED0 | none |
| `\p{S}` | U+20C1, U+2B96, U+FBC3–FBD2, U+FD90–FD91, U+FDC8–FDCE, U+10ED1–10ED8, U+1CCFA–1CCFC, U+1CEBA–1CED0, U+1CEE0–1CEF0, U+1F6D8, U+1F777–1F77A, U+1F8D0–1F8D8, U+1FA54–1FA57, U+1FA8A, U+1FA8E, U+1FAC8, U+1FACD, U+1FAEA, U+1FAEF, U+1FBFA | none |
| `\p{Sm}` | U+1CEF0, U+1F8D0–1F8D8 | none |
| `\p{Sc}` | U+20C1 | none |
| `\p{So}` | U+2B96, U+FBC3–FBD2, U+FD90–FD91, U+FDC8–FDCE, U+10ED1–10ED8, U+1CCFA–1CCFC, U+1CEBA–1CED0, U+1CEE0–1CEEF, U+1F6D8, U+1F777–1F77A, U+1FA54–1FA57, U+1FA8A, U+1FA8E, U+1FAC8, U+1FACD, U+1FAEA, U+1FAEF, U+1FBFA | none |
| `(?i)\p{Lu}` | U+A7CE–A7CF, U+A7D2–A7D5, U+16EA0–16EB8, U+16EBB–16ED3 | none |
| `(?i)\p{Ll}` | U+A7CE–A7CF, U+A7D2, U+A7D4, U+16EA0–16EB8, U+16EBB–16ED3 | U+0295 |
| `\p{Arabic}` | U+088F, U+FBC3–FBD2, U+FD90–FD91, U+FDC8–FDCE, U+10EC5–10EC7, U+10ED0–10ED8, U+10EFA–10EFB | none |
| `\p{Common}` | U+20C1, U+2B96, U+1CCFA–1CCFC, U+1CEBA–1CED0, U+1CEE0–1CEF0, U+1F6D8, U+1F777–1F77A, U+1F8D0–1F8D8, U+1FA54–1FA57, U+1FA8A, U+1FA8E, U+1FAC8, U+1FACD, U+1FAEA, U+1FAEF, U+1FBFA | none |
| `\p{Han}` | U+16FF2–16FF6, U+2B73A–2B73F, U+2CEA2–2CEAD, U+323B0–33479 | none |
| `\p{Inherited}` | U+1ACF–1ADD, U+1AE0–1AEB | none |
| `\p{Kannada}` | U+0CDC | none |
| `\p{Latin}` | U+A7CE–A7CF, U+A7D2, U+A7D4, U+A7F1 | none |
| `\p{Sharada}` | U+11B60–11B67 | none |
| `\p{Tangut}` | U+187F8–187FF, U+18D09–18D1E, U+18D80–18DF2 | none |
| `\p{Telugu}` | U+0C5C | none |

- `(?i)` folds as Go does, but for the pairs 17.0.0 added: U+A7CE and U+A7CF, U+A7D2 and U+A7D3, U+A7D4 and U+A7D5, and U+16EA0 to U+16EB8 with U+16EBB to U+16ED3. Go folds each pair; Blood matches each scalar only to itself.
- `\w` and `\d` leave out what 17.0.0 added to their categories, such as U+11DE0.
