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
