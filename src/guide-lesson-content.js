import { CONFIG, getDemolitionPreview, getBuildingPosition } from '@game/sim';
import { ExplorationContacts } from './exploration.js';
import { ExpeditionGuide } from '@game/guide';

// Derives the current localized lesson from the guide, legal targets and actual simulation state.
export class GuideLessonContent {
    #port;
    constructor(port) {
        this.#port = port;
    }
    gatheringGuide(title, cost) {
        const { appScenes, tr, screenSession, fieldGuide, guideTargets, fieldCommands, document, $ } = this.#port;

        const parts = Math.floor(appScenes.state.resources.parts);
        const balance = tr(`부품 ${parts}/${cost}`, `Parts ${parts}/${cost}`);
        const controls = { title, detail: balance, focusParts: true };
        if (screenSession.screen !== 'play' || !fieldGuide.active.hasSalvage) return controls;
        if (appScenes.state.base.target && appScenes.state.order.type === 'follow')
            return {
                title: tr('마을이 이동 중이에요', 'Village on the move'),
                detail: balance,
            };
        const salvage = guideTargets.guideSalvage();
        if (!salvage) return controls;
        if (!salvage.point)
            return {
                title: tr('일꾼이 광맥에서 부품을 회수해요', 'Workers collect parts from the deposit'),
                detail: balance,
            };
        if (fieldCommands.selected !== 'move')
            return {
                title: tr('마을 이동을 선택하세요', 'Select Village Move'),
                detail: balance,
                target: '#cmd-move',
            };
        const point = guideTargets.screenPoint(salvage.point.x, salvage.point.y, 0);
        return point && document.elementFromPoint(point.x, point.y) === $('world')
            ? {
                  title: tr('광맥 옆 표시로 이동하세요', 'Move to the marker by the deposit'),
                  detail: balance + ' · ' + tr('일꾼이 자동으로 회수해요', 'Workers collect automatically'),
                  point,
              }
            : controls;
    }

    buildLesson(plan) {
        const { socketLabel, unitName, screenSession, planning, facilityCatalog, tr, $ } = this.#port;

        const radar = plan.type === 'radar';
        const label = radar ? socketLabel('radar') : unitName(CONFIG.buildings[plan.type].squad.type);
        const growthRoute = radar ? 'radar' : 'build';
        if (
            screenSession.screen !== 'build' ||
            planning.mode !== 'place' ||
            facilityCatalog.tab !== (radar ? 'socket' : 'barracks')
        )
            return {
                title: radar ? tr('레이더를 지으세요', 'Build a radar') : tr('새 부대를 만드세요', 'Add a squad'),
                detail: tr(label + ' · 부품 ' + plan.cost, label + ' · ' + plan.cost + ' parts'),
                target:
                    screenSession.screen !== 'build'
                        ? '#growth-button'
                        : radar
                          ? '#facility-mode-utility'
                          : '#facility-mode-build',
                growthRoute,
            };
        const picker = $('rect-picker');
        if (picker && !picker.hidden && picker.querySelector('[data-place-type="' + plan.type + '"]:enabled'))
            return { title: tr(label + ' 선택', 'Choose ' + label), growthRoute };
        const size = plan.w + '×' + plan.h;
        return {
            title:
                plan.type === 'barracks'
                    ? tr('빈 한 칸을 누르세요', 'Tap one free cell')
                    : tr(size + '칸을 드래그하세요', 'Drag over ' + size + ' cells'),
            detail: tr(label + ' 선택', 'Choose ' + label),
            focusCell: true,
            growthRoute,
        };
    }

    radarGuide() {
        const { fieldGuide, appScenes, tr, screenSession } = this.#port;

        const plan = fieldGuide.active.radarPlan(appScenes.state);
        if (!plan)
            return {
                title: tr('레이더를 놓을 자리를 만드세요', 'Make room for the radar'),
                detail: tr(
                    '시설을 옮겨 2×2칸을 비우거나 마을을 확장하세요',
                    'Clear a 2×2 space or expand your village',
                ),
                target: screenSession.screen === 'build' ? '#facility-mode-manage' : '#growth-button',
            };
        if (plan.facility) return this.demolitionGuide('socket', plan.facility, plan.cost);
        if (plan.radar) return { title: tr('레이더 건설 중', 'Building radar') };
        if (appScenes.state.resources.parts < plan.cost)
            return this.gatheringGuide(tr('레이더에 쓸 부품을 모으세요', 'Gather parts for the radar'), plan.cost);
        return this.buildLesson(plan);
    }

    scoutFightContent() {
        const { screenSession, tr, fieldGuide, appScenes, guideTargets, goalDirection } = this.#port;

        if (screenSession.screen === 'build')
            return {
                title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
                detail: tr('레이더로 찾은 적을 확인할 차례예요', 'See what the radar has found'),
                target: '#close-growth',
            };
        const view = fieldGuide.active.scoutView ?? ExplorationContacts.observe(appScenes.state);
        if (!view.reading)
            return {
                title: tr('레이더 탐지 대기', 'Waiting for radar'),
                detail: tr(
                    `탐지에 전류 ${CONFIG.buildings.radar.energyPerScan} 필요`,
                    `Needs ${CONFIG.buildings.radar.energyPerScan} power per scan`,
                ),
            };
        const target = fieldGuide.active.scoutRecommendation(appScenes.state, view);
        if (!target) return this.scoutSearchContent(view);
        const name = tr('정찰한 적 마을', 'Scouted village');
        const advancing = ExpeditionGuide.scoutOrderMatches(appScenes.state, target);
        const marker = guideTargets.goalMarker(target);
        return {
            title: advancing
                ? tr(`${name}로 진격 중`, 'Advancing to the scouted enemy')
                : tr(`${name} 공략`, `Attack: ${name}`),
            detail: goalDirection(target, marker),
            enemyPoint: marker,
            point: marker,
            action: advancing ? null : 'advance',
            use: advancing ? null : () => this.#port.guideActions.advanceScoutFight(target),
        };
    }

    scoutSearchContent(view) {
        const { tr, fieldObjectives, movingToGoal, appScenes, goalDirection } = this.#port;

        if (!(view.power.troops > 0))
            return {
                title: tr('병력 충원 중', 'Replenishing squads'),
            };
        const point = fieldObjectives.scout(view);
        if (!point)
            return {
                title: tr('주변에 싸울 만한 적이 없어요', 'No suitable enemies nearby'),
                detail: tr('미니맵에서 다음 구역을 살펴보세요', 'Check the map for another area'),
            };
        const moving = movingToGoal({ kind: 'scout', point });
        const canScout = !moving && !appScenes.state.base.jump;
        return {
            title: moving
                ? tr('정찰 중', 'Scouting')
                : tr('싸울 만한 적을 찾아보세요', 'Find a fight your squad can take'),
            detail: goalDirection(point),
            action: canScout ? 'scout' : null,
            use: canScout ? () => this.#port.guideActions.advanceScoutSearch(point) : null,
        };
    }

    jumpGuideContent() {
        const { screenSession, tr, appScenes, guideTargets } = this.#port;

        if (screenSession.screen === 'build')
            return {
                title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
                target: '#close-growth',
            };
        if (appScenes.state.base.jump)
            return {
                title: tr('마을이 뛰는 중', 'Village in the air'),
            };
        if (appScenes.state.base.jumpAim)
            return {
                title: tr('놓으면 점프', 'Release to jump'),
            };
        const point = guideTargets.jumpPracticePoint();
        return {
            title: point
                ? tr('꾹 눌러 점프 조준', 'Hold to aim your jump')
                : tr('마을 앞 빈 바닥을 꾹 누르기', 'Hold the ground in front of your village'),
            point,
        };
    }

    fullDeckGuide(type) {
        const { guideTargets } = this.#port;

        const chosen = guideTargets.demolitionCandidate();
        return chosen ? this.demolitionGuide(type, chosen) : null;
    }

    demolitionGuide(type, chosen, remainingCost) {
        const {
            isBarracks,
            blockLabel,
            socketLabel,
            appScenes,
            displayedWorld,
            presentationFrames,
            guideTargets,
            renderer,
            tr,
            planning,
            document,
            $,
            navigation,
        } = this.#port;

        const label = isBarracks(chosen.type) ? blockLabel('barracks') : socketLabel(chosen.type);
        const refund = getDemolitionPreview(appScenes.state, chosen.id).refund.parts;
        const shown = displayedWorld();
        const target = shown && !presentationFrames.layoutPending ? getBuildingPosition(shown.base, chosen) : null;
        const point = target ? guideTargets.screenPoint(target.x, target.y, renderer.getDeckHeight(shown)) : null;
        return {
            title:
                remainingCost == null
                    ? tr('빈 칸을 하나 만드세요', 'Make a free cell')
                    : tr('레이더를 놓을 자리를 만드세요', 'Make room for the radar'),
            detail:
                label +
                (remainingCost == null
                    ? tr(' · 철거 후 다시 배치', ' · Remove it, then place again')
                    : tr(
                          ` · 철거 시 +${refund} 부품 · 레이더 ${remainingCost}`,
                          ` · Remove for +${refund} parts · Radar ${remainingCost}`,
                      )),
            point:
                planning.mode === 'manage' && point && document.elementFromPoint(point.x, point.y) === $('world')
                    ? point
                    : null,
            actionLabel: tr('철거할 시설 보기', 'Show facility'),
            use: () => {
                planning.guideDemolition(chosen.id, type);
                navigation.navigate({
                    screen: 'build',
                    item: type,
                    query: { stage: 'manage', building: String(chosen.id) },
                });
                requestAnimationFrame(() => $('demolish-building').focus({ preventScroll: true }));
            },
        };
    }

    guideContent(id) {
        const { appScenes, tr } = this.#port;

        if (id === 'jump') return this.jumpGuideContent();
        if (id === 'radar') return this.radarGuide();
        if (id === 'scout-fight') return this.scoutFightContent();
        if (id === 'squad') {
            const plan = ExpeditionGuide.squadPlan(appScenes.state);
            if (!plan) return this.fullDeckGuide('barracks') ?? {};
            if (appScenes.state.resources.parts < plan.cost)
                return this.gatheringGuide(tr('병영을 지을 부품을 모으세요', 'Gather parts for barracks'), plan.cost);
            return this.buildLesson(plan);
        }
        if (id === 'hunt') return this.#hunt();
    }
    #hunt() {
        const { appScenes, tr, screenSession, fieldCommands, EN, guideTargets, fieldGuide, goalDirection } = this.#port;

        if (screenSession.screen === 'build')
            return {
                title: tr('전장으로 돌아가세요', 'Return to the battlefield'),
                detail: tr('새 부대를 진격시켜 보세요', 'Try advancing your squad'),
                target: '#close-growth',
            };
        if (fieldCommands.selected !== 'attack')
            return {
                title: tr('진격을 선택하세요', `Select ${EN.attack}`),
                detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'),
                target: '#cmd-attack',
            };
        const hunt = guideTargets.guideHuntTarget();
        const point = guideTargets.goalMarker(hunt);
        if (
            fieldGuide.active.huntAdvancing(appScenes.state) &&
            (appScenes.state.base.moving || ExpeditionGuide.squadInAction(appScenes.state))
        )
            return {
                title: tr('부대가 진격 중이에요', 'Squads advancing'),
                detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'),
            };
        if (!hunt)
            return {
                title: tr('빈 땅을 눌러 진격하세요', 'Tap open ground to advance'),
                detail: tr('부대가 앞장서고 마을이 따라와요', 'Squads lead, the village follows'),
            };
        return {
            title: hunt.loot
                ? tr('떨어진 부품 쪽으로 진격하세요', 'Advance toward the dropped parts')
                : tr('약한 적 마을을 누르세요', 'Tap the weak enemy village'),
            detail: goalDirection(hunt, point),
            point,
            enemyPoint: hunt.loot ? null : point,
            focusHunt: !point,
            actionLabel: hunt.loot && !point ? tr('부품 위치', 'Find parts') : null,
        };
    }
}
