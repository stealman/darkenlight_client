# Optimalizace klienta

## Sdílení animačních dat monster

- [x] Zachovat jednu časovou osu v Blenderu. Sdílet neměnné stopy a klíčové snímky mezi klipy a instancemi při nezávislém přehrávání.
- [x] Kopírovat jen upravované stopy. Ověřit izolaci rotace hlavy ohnivé krysy při útoku.
- [ ] Pokud se prokáže vyšší cena skoků po časové ose, porovnat i krátké klipy připravené jednou při načtení modelu. Zachovat interpolaci na hranicích klipů.
- [x] Porovnat počet stop a odkazů na klíče, zkontrolovat přechody mezi animacemi a opětovné použití modelů.
- [ ] Na zařízení s malou pamětí změřit špičkovou spotřebu paměti a časy snímků při hromadném objevení monster.

Výchozí místa v kódu jsou [MonsterTemplate.getAnimationClip](../src/babylon/monsters/codebook/monsterTemplates.ts), [úpravy klipů monster](../src/babylon/monsters/codebook/monsterBonesAnims.ts) a [MeshAnimation](../src/babylon/animations/animation.ts).

## Opakované zápisy parametrů statických světel do shaderu

- [x] Změřit počet zápisů a režii [StaticShaderLighting.hardBindForSubMesh](../src/babylon/scene/lighting/staticShaderLighting.ts) ve vesnici.
- [x] Vynechat opakované zápisy při shodě světel. Ověřit sdílený materiál s různými světly, přechody intenzity a zhasnutí posledního světla.
- [x] Porovnat statické FPS a časy snímků za pohybu.

## Statický test FPS ve vesnici

Pro porovnání výkonu na tomto PC používej **teoretické FPS** (druhá hodnota za `|`). Reálné FPS se často drží u 165 a menší rozdíly ve výkonu zakryjí. Po 30 s ustálení zaznamenej 12 odečtů po 2 s. Uveď minimum, maximum a medián.

### 29. 12. 2026 – kontrolní měření ve vesnici

Chrome 159.0.8154.113, RTX 3070 (D3D11), 2560 × 1313, DPR 1, PC, HIGH, kamera 100 %, limit 90 FPS vypnutý. GM ve světě 1 (`7c45b2c176ce`) na X 952, Z 996 v 01:00. Každý běh začal novým spuštěním hry. V každé dvojici byl nejdřív HUD zapnutý, po vypnutí zůstaly viditelné FPS a nastavení.

| Statický test | HUD zapnutý (min–max) | Medián s HUDem | HUD vypnutý (min–max) | Medián bez HUDu |
|---|---:|---:|---:|---:|
| První | 275–318 | 299 | 223–300 | 290,5 |
| Opakovaný | 229–316 | 296,5 | 298–336 | 313 |

Medián reálných FPS byl ve všech čtyřech bězích 165. Dva ze 48 odečtů klesly na 145 a 137 FPS. V obou případech se vykreslovalo přes 490 tisíc trojúhelníků. Příčinu poklesů samotné odečty neurčují.

### 21. 12. 2026 – regenerace HP a výdrže na PC

Chrome 159, RTX 3070 (D3D11), 2560 × 1313, DPR 1, PC, HIGH, kamera 100 %, limit 90 FPS vypnutý. GM ve světě 1 (`b52481157587`) na X 952, Z 996 v 01:00. Každý běh začal novým spuštěním hry, vždy nejdřív s HUDem. Při vypnutí zůstaly viditelné FPS a nastavení.

| Statický test | HUD zapnutý (min–max) | Medián s HUDem | HUD vypnutý (min–max) | Medián bez HUDu | Nárůst mediánu po vypnutí |
|---|---:|---:|---:|---:|---:|
| Před úpravou | 274–322 | 312 | 298–332 | 321,5 | +9,5 FPS (+3,04 %) |
| Po úpravě | 253–323 | 302 | 314–335 | 327 | +25 FPS (+8,28 %) |
| Po úpravě, opakování | 296–333 | 316,5 | 316–338 | 325,5 | +9 FPS (+2,84 %) |

Samostatné starty nepotvrdily stabilní nárůst FPS. Kolísal i počet vykreslených trojúhelníků. Pro izolaci vlivu HUDu proběhly navíc série se střídáním variant v jedné scéně. V první z nich vyšel medián s celým HUDem 308,5 FPS, bez tlačítek akcí 305, bez ukazatelů HP, MP a výdrže 327,5, bez spodní lišty 333 a bez HUDu 335,5 FPS. Po 30 s ustálení následovalo po každém přepnutí 1,9 s čekání a čtyři odečty po 1,04 s. Každá varianta běžela třikrát, celý HUD čtyřikrát.

#### Ověření animace při regeneraci v jedné scéně

GM průběžně doplňoval HP a výdrž. Původní a upravená varianta se lišily pouze časováním přechodu hladiny při malém přírůstku. Pět dvojic střídalo pořadí A/B a B/A. Po úvodních 30 s a dalších 1,9 s po každém přepnutí následovalo pět odečtů po 1,04 s. Tabulka uvádí medián všech odečtů FPS a medián počtu přepočtů za měřených 5,2 s z Chrome Performance.

| Varianta | Počet bloků | Teoretické FPS | Přepočty stylů | Přepočty rozložení |
|---|---:|---:|---:|---:|
| Původní průběh | 5 | 302 | 311 | 301 |
| Upravený průběh | 5 | 320 | 35 | 30 |
| Po úpravě bez animace proudění tekutin | 3 | 323 | 34 | 29 |
| Po úpravě bez popisků a indikátorů | 3 | 316 | 34 | 29 |
| Vypnutý HUD | 4 | 328 | 7 | 7 |

Mediány jednotlivých dvojic vzrostly o 20, 20, 19, 10 a 7 FPS. Největší potvrzenou režii při regeneraci způsobovaly opakované přepočty stylů a rozložení při animaci děděné hodnoty `--hud-level`. Samotné vypnutí proudění ani popisků po úpravě nepřineslo srovnatelný přínos. Při plných ukazatelích se tento přechod nespouští. Rozdíl v teoretických FPS nelze přímo převést na čas práce HUDu, protože Babylon měří pouze vykreslení scény.

Kontrolní série bez měřicích funkcí uvnitř herní smyčky střídala osm variant po čtyřech blocích (1,9 s ustálení, 4 odečty po 1,04 s). Původní časování mělo medián 311,5 FPS, upravené 330,5 a vypnutý HUD 350,5. Medián počtu přepočtů rozložení klesl z 241,5 na 23,5 za blok. U upravené verze vyšly mediány bez minimapy a menu 327,5 FPS, bez spodní lišty 319,5, bez popisků a indikátorů 330, bez proudění 329 a bez popisků i proudění 333,5. Žádné samostatné vypnutí z této skupiny spolehlivě nevysvětlilo zbývající rozdíl.

### 21. 12. 2026 – jmenovky NPC a spodní lišta HUDu

Chrome 159, RTX 3070 (D3D11), 2560 × 1313, DPR 1, PC, HIGH, kamera 100 %, limit 90 FPS vypnutý. GM stojí ve světě 1 (e2b8da64a998) na X 952, Z 996 v 01:00. Každý sloupec v dvojici má samostatný start hry, nejdřív s HUDem. Vypnutí zachovává počítadlo FPS a nastavení. Mapa a výchozí pozice se oproti předchozímu dni změnily.

| Měření | HUD zapnutý (min–max) | Medián s HUDem | HUD vypnutý (min–max) | Medián bez HUDu | Nárůst mediánu po vypnutí |
|---|---:|---:|---:|---:|---:|
| Před optimalizací | 258–322 | 300 | 238–337 | 318 | +18 FPS (+6,00 %) |
| S uloženými jmenovkami | 261–329 | 307,5 | 183–348 | 332,5 | +25 FPS (+8,13 %) |
| Opakované | 223–310 | 294 | 310–357 | 348 | +54 FPS (+18,37 %) |
| Po odebrání translateZ(0) na canvasech baněk | 276–325 | 312 | 320–352 | 341 | +29 FPS (+9,29 %) |

V odděleném profilování sedmi jmenovek NPC a stráží klesl jejich souhrnný čas na snímek z 0,162–0,164 ms na 0,036 ms. Celá vrstva popisků a indikátorů klesla z 0,223–0,224 ms na 0,092–0,093 ms. Jde o čas v JavaScriptu včetně zadávání kreslicích příkazů. Statické běhy nepotvrdily trvalý nárůst teoretických FPS.

Doplňková diagnostika přepínala skupiny ve stejné scéně po 30 s ustálení. Po každé změně následovalo 1,9 s bez odečtů a 7 vzorků v intervalu 1,05 s. Mediány ze všech vzorků dané varianty byly 321 FPS pro celý HUD, 321 bez vrstvy popisků a indikátorů, 313,5 bez animace tekutin, 326 se samotnou vrstvou popisků a indikátorů a 339,5 po vypnutí HUDu. Samostatný pokus s průhledností nastavenou po částech místo celé skupiny dal 315 proti 310 FPS, rozsahy se překrývaly. V obou pokusech zůstalo viditelné měření a nastavení.

#### Rozdělení nákladů HUDu

Dvě další diagnostické série proběhly ve stejné konfiguraci. V každé se za běhu střídalo šest variant, každá třikrát. Po 30 s ustálení hry a 1,9 s po každém přepnutí následovalo 8 vzorků po 1,05 s. Tabulka uvádí mediány 24 odečtů teoretických FPS na variantu. Každá série má vlastní výchozí hodnotu.

| První série | FPS | Druhá série | FPS |
|---|---:|---|---:|
| Celý HUD | 316 | Celý HUD | 316,5 |
| Bez minimapy a menu | 321,5 | Bez tlačítek akcí | 320 |
| Bez stavů, cíle, úkolů, oznámení a značek | 325 | Bez HP, MP a staminy | 331,5 |
| Bez popisků a indikátorů | 330 | Bez animace tekutin | 315 |
| Bez spodní lišty | 337,5 | Bez spodní lišty | 337 |
| Vypnutý HUD | 344 | Bez vynucení vrstev pro animaci tekutin | 327,5 |

Největší opakovatelný rozdíl mezi skupinami vykázala spodní lišta. Samotné vypnutí animace nepomohlo. Bez CSS transformace translateZ(0) na obou malých canvasech vyšly dílčí mediány 320 / 333,5 / 333,5 proti 293 / 333 / 319 s transformací. Rozsahy se překrývají. Babylon měří čas uvnitř vykreslení scény, většina aktualizací HUDu probíhá před ním. Rozdíl FPS proto nelze přímo připsat času JavaScriptu v konkrétní komponentě.

### 20. 12. 2026 – vliv HUDu na teoretické FPS

Chrome 159, RTX 3070 (D3D11), 2560 × 1313, DPR 1, PC, HIGH, kamera 100 %, limit 90 FPS vypnutý. GM stojí ve světě 1 (`6b1e6cb1a8c6`) na X 951, Z 996 v 01:00. Každý běh začal novým spuštěním hry. V obou dvojicích byl nejdřív HUD zapnutý a poté vypnutý. Počítadlo FPS a tlačítko nastavení zůstaly viditelné.

| Měření | HUD zapnutý (min–max) | Medián s HUDem | HUD vypnutý (min–max) | Medián bez HUDu | Nárůst mediánu po vypnutí |
|---|---:|---:|---:|---:|---:|
| První | 301–344 | 328,5 | 268–358 | 337,5 | +9 FPS (+2,74 %) |
| Opakované | 293–327 | 312,5 | 311–352 | 334,5 | +22 FPS (+7,04 %) |

### Předchozí měření s přepínáním HUDu za běhu

Měření z 20. 12. 2026 proběhlo na klientu `cf4c4d44` se světem `6b1e6cb1a8c6`. Chrome 159, RTX 3070 (D3D11), 2560 × 1313, DPR 1, PC, HIGH, kamera 100 %, limit 90 FPS vypnutý. GM stojí ve světě 1 na X 951, Z 996 v 01:00. V každé dvojici zůstala otevřená stejná scéna. HUD se přepínal v Nastavení → GUI, počítadlo FPS a tlačítko nastavení zůstaly viditelné.

Po 30 s ustálení následuje 12 odečtů po 2 s. Medián a rozsah vycházejí z počítadla FPS. Průměr vychází z celkového počtu snímků mezi prvním a posledním odečtem. Teoretické FPS jsou odhadem enginu podle času vykreslení.

| Dvojice | Pořadí | HUD | Medián FPS | Min–max FPS | Průměr FPS | Teoretické FPS (medián) | Draw calls (medián) |
|---|---|---|---:|---:|---:|---:|---:|
| 1 | 1 | zapnutý | 163 | 88–165 | 153,75 | 272 | 135 |
| 1 | 2 | vypnutý | 165 | 165–165 | 164,76 | 360,5 | 100 |
| 2 | 1 | vypnutý | 165 | 165–165 | 164,76 | 342,5 | 121 |
| 2 | 2 | zapnutý | 165 | 164–165 | 163,80 | 335 | 111 |
| 3 | 1 | zapnutý | 165 | 164–167 | 163,40 | 310,5 | 100,5 |
| 3 | 2 | vypnutý | 165 | 165–165 | 164,86 | 362,5 | 121 |

V první dvojici klesl průměr s HUDem o 6,68 %. Při 88 FPS se vykreslovalo 469 644 trojúhelníků oproti 177 891 na začátku běhu. Příčina výkyvu není potvrzená. V kontrolních dvojicích klesl průměr s HUDem o 0,58 % a 0,89 %. Poblíž 165 FPS tento test nerozliší menší rozdíly ve výkonové rezervě.
