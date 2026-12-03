# Bundled label fonts

Open-licence fonts for map labels, copied unmodified from the google/fonts repository
(https://github.com/google/fonts, `ofl/` folder). Each family folder keeps its `OFL.txt`
(SIL Open Font License 1.1), which permits bundling and redistribution with the app.

## Verified upstream provenance

On 2026-12-03, all nine font binaries and all six family `OFL.txt` files were compared
byte-for-byte against
[`google/fonts` revision a3ce071dcb9e6fee84b92523b8064a9eee8742ad](https://github.com/google/fonts/tree/a3ce071dcb9e6fee84b92523b8064a9eee8742ad/ofl).
Every file matched. No font binaries or license notices were modified.

| Folder | Family | Files |
| --- | --- | --- |
| uncialantiqua | Uncial Antiqua | UncialAntiqua-Regular.ttf |
| medievalsharp | MedievalSharp | MedievalSharp.ttf |
| imfelldwpica | IM FELL DW Pica | IMFePIrm28P.ttf |
| cinzeldecorative | Cinzel Decorative | CinzelDecorative-Regular.ttf, CinzelDecorative-Bold.ttf |
| pirataone | Pirata One | PirataOne-Regular.ttf |
| almendra | Almendra | Almendra-Regular.ttf, Almendra-Bold.ttf, Almendra-Italic.ttf |

## Redistribution

The [OFL guidance](https://openfontlicense.org/how-to-use-ofl-fonts/) permits bundling,
self-hosting and redistributing these fonts with software, including commercial software.
Keep each family's original copyright and `OFL.txt` notice with the font files.
Do not sell the fonts on their own. Modified fonts remain under the OFL and must respect
any Reserved Font Names.

Maps and other graphics made with these fonts do not have to adopt the font license.
The OFL also does not require the rest of the application to use that license.

### MedievalSharp metadata

The upstream MedievalSharp binary's embedded license refers to the Reserved Font Name
`NovaRound`, while its accompanying upstream `OFL.txt` names `MedievalSharp`.
Both bundled files are byte-identical to the pinned upstream copies. This discrepancy
is present upstream, not introduced by this application. Keep both original notices;
the font is redistributed unmodified, so no font-renaming requirement is triggered.
