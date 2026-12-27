import { DomValue, GameIcons } from './game-dom.js';
// Panel state survives repainting; toggling the same ledger closes instead
// of creating another panel. Formatting never mutates the simulation rates.
export class ResourcePanel {
    #focus = null;
    #renderedKey = null;
    #doc;
    #element;
    constructor(doc, element) {
        this.#doc = doc;
        this.#element = element;
    }
    get focus() {
        return this.#focus;
    }
    close() {
        this.#focus = null;
        this.#doc.body.classList.remove('resource-open');
        this.#element('resource-details').hidden = true;
        for (const kind of ['combat', 'parts', 'energy'])
            this.#element(kind + '-info').setAttribute('aria-expanded', 'false');
    }
    toggle(kind) {
        if (this.#focus === kind) {
            this.close();
            return false;
        }
        this.#focus = kind;
        this.#doc.body.classList.add('resource-open');
        this.#element('resource-details').hidden = false;
        for (const id of ['combat', 'parts', 'energy'])
            this.#element(id + '-info').setAttribute('aria-expanded', String(kind === id));
        return true;
    }
    changed(language, recent) {
        const key = this.#focus + ':' + language + ':' + (recent?.endMs ?? '');
        if (this.#renderedKey === key) return false;
        this.#renderedKey = key;
        return true;
    }
    static rate(rate, tr) {
        const rounded = Math.round(rate);
        if (Math.abs(rate - rounded) < 1e-9) return rounded + '/' + tr('초', 's');
        const magnitude = Math.abs(rate * 60),
            value = Math.round(magnitude);
        const text = value === 0 ? '<1' : Math.abs(magnitude - value) < 1e-9 ? String(value) : '≈' + value;
        return (rate < 0 ? '−' : '') + text + '/' + tr('분', 'min');
    }
    static sources({ turret, orbit, engine, magnet, radar, repair }, tr, socketLabel) {
        return (
            [
                [tr('포탑', 'Turrets'), turret],
                [socketLabel('orbit'), orbit],
                [tr('엔진', 'Engine'), engine],
                [tr('회수기', 'Magnet'), magnet],
                [tr('레이더', 'Radar'), radar],
                [tr('수리', 'Repair'), repair],
            ]
                .filter(([, rate]) => rate > 0)
                .map(([name, rate]) => name + ' ' + ResourcePanel.rate(rate, tr))
                .join(' · ') || tr('소비 없음', 'No consumption')
        );
    }
    static displayForce(value) {
        return Math.round(value).toLocaleString();
    }

    #updateCombatPower(power, tr) {
        const $ = this.#element;
        const button = $('combat-info');
        if (button.hidden === Boolean(power)) button.hidden = !power;
        if (!power) return;
        const current = ResourcePanel.displayForce(power.current);
        DomValue.setText($('combat-value'), current);
        DomValue.setAttribute(
            button,
            'aria-label',
            tr(`전투력 ${current} · 부대 구성 보기`, `Strength ${current} · Show squads`),
        );
        DomValue.setAttribute(button, 'title', tr('마을 전투력 보기', 'Show combat strength'));
    }

    render(
        view,
        {
            state,
            power,
            paused,
            language,
            tr,
            unitName,
            socketLabel,
            latestEncounter,
            renderEncounter,
            refresh,
            linked,
            workerCapacity,
        },
    ) {
        const $ = this.#element;
        const powerRate = (rate) => ResourcePanel.rate(rate, tr);
        const powerBySource = (rates) => ResourcePanel.sources(rates, tr, socketLabel);
        this.#updateCombatPower(power, tr);
        const economy = view.economy;
        const full = state.resources.energy >= state.energyCap;
        DomValue.setText($('workers-source'), tr(`일꾼 ${economy.workersTotal}기`, `${economy.workersTotal} workers`));
        DomValue.setText(
            $('parts-source'),
            tr(`일꾼 운반 ${economy.partsInTransit}`, `${economy.partsInTransit} in transit`),
        );
        DomValue.setText(
            $('energy-source'),
            full
                ? tr('저장 가득 참', 'Storage full')
                : paused
                  ? tr('일시정지', 'Paused')
                  : tr(`공급 +${powerRate(economy.powerPerSecond)}`, `+${powerRate(economy.powerPerSecond)} supply`),
        );
        $('energy-info').classList.toggle('full', full);
        if (!this.#focus) return;

        const recent = this.#focus === 'combat' && latestEncounter();
        if (this.changed(language, recent)) {
            this.#buildResourceDetails(this.#focus, tr, refresh);
            if (recent) renderEncounter($('resource-body'), recent);
        }
        if (this.#focus === 'combat') return this.#renderCombatDetails(power, tr, unitName);
        if (this.#focus === 'parts') return this.#renderParts(economy, tr, linked, workerCapacity);
        this.#renderEnergy(state, economy, full, paused, tr, powerRate, powerBySource);
    }

    #renderCombatDetails(power, tr, unitName) {
        const $ = this.#element;
        if (!power) return this.close();
        DomValue.setText($('detail-combat-current'), ResourcePanel.displayForce(power.current));
        DomValue.setText($('detail-combat-full'), ResourcePanel.displayForce(power.full));
        DomValue.setText(
            $('detail-combat-roles'),
            power.roles
                .map(({ type, currentCount, count }) => unitName(type) + ' ' + currentCount + '/' + count)
                .join(' · ') || tr('전투 부대 없음', 'No combat squads'),
        );
    }

    #renderParts(economy, tr, linked, workerCapacity) {
        const $ = this.#element;
        DomValue.setText($('detail-parts-in-transit'), economy.partsInTransit);
        const magnetLinked = linked();
        DomValue.setText($('detail-hauling'), magnetLinked ? tr('전자석 회수', 'Magnet') : tr('일꾼 운반', 'Hauling'));
        DomValue.setText(
            $('detail-mining'),
            magnetLinked
                ? tr(
                      '회수 범위 안에서는 일꾼이 계속 채굴해요. 전류가 부족하거나 범위를 벗어나면 직접 운반해요.',
                      'Workers keep mining while the magnet collects. Out of power or out of range, workers haul the parts home.',
                  )
                : tr(
                      '코어에서 일꾼을 ' +
                          workerCapacity +
                          '명까지 충원해요. 일꾼은 광맥에서 부품을 캐고 마을에 가져와요.',
                      'The core provides up to ' +
                          workerCapacity +
                          ' workers. They mine the deposits and haul parts home.',
                  ),
        );

        DomValue.setText($('detail-working-workers'), `${economy.workingWorkers} / ${economy.workersTotal}`);
    }

    #renderEnergy(state, economy, full, paused, tr, powerRate, powerBySource) {
        const $ = this.#element;
        const status = full
            ? tr('저장 가득 참', 'Storage full')
            : paused
              ? tr('일시정지', 'Paused')
              : tr(
                    `저장 ${Math.floor(state.resources.energy)}/${state.energyCap}`,
                    `Stored ${Math.floor(state.resources.energy)}/${state.energyCap}`,
                );
        DomValue.setText($('detail-power-status'), status);
        DomValue.setText($('detail-power-supply'), powerRate(economy.powerPerSecond));
        this.#renderEnergyDiagnostics(economy, paused, tr, powerRate, powerBySource);
    }

    #renderEnergyDiagnostics(economy, paused, tr, powerRate, powerBySource) {
        const $ = this.#element;
        if (!$('resource-power-diagnostics').open) return;
        const recent = economy.recentRates;
        const windowSeconds = economy.recentEnergyWindowMs / 1000;
        DomValue.setText($('detail-power-total'), powerRate(economy.powerPerSecond));
        DomValue.setText($('detail-power-spent'), powerRate(economy.recentEnergySpentPerSecond));
        DomValue.setText($('detail-power-window'), tr(`최근 ${windowSeconds}초`, `Last ${windowSeconds}s`));
        DomValue.setText($('detail-power-net'), `${recent.net >= 0 ? '+' : ''}${powerRate(recent.net)}`);
        DomValue.setText(
            $('detail-power-generation'),
            tr(`실제 충전 ${powerRate(recent.generation)}`, `Added ${powerRate(recent.generation)}`),
        );
        DomValue.setText($('detail-actual-sources'), powerBySource(recent));
        DomValue.setText($('detail-power-demand'), powerRate(paused ? 0 : economy.demandPerSecond));
        DomValue.setText(
            $('detail-power-sources'),
            tr(
                `코어 ${powerRate(economy.corePowerPerSecond)} · 발전소 ${economy.generatorCount}개 ${powerRate(economy.generatorPowerPerSecond)}` +
                    (economy.padPowerPerSecond ? ' · 패드 +' + powerRate(economy.padPowerPerSecond) : ''),
                `Core ${powerRate(economy.corePowerPerSecond)} · Stations (${economy.generatorCount}) ${powerRate(economy.generatorPowerPerSecond)}` +
                    (economy.padPowerPerSecond ? ' · Pad +' + powerRate(economy.padPowerPerSecond) : ''),
            ),
        );
        DomValue.setText(
            $('detail-demand-sources'),
            paused
                ? tr('일시정지', 'Paused')
                : powerBySource({
                      ...recent,
                      turret: economy.turretDemandPerSecond,
                      orbit: economy.orbitDemandPerSecond,
                      engine: economy.engineDemandPerSecond,
                  }),
        );
        const capacity = $('detail-turret-capacity');
        DomValue.setText(
            capacity,
            tr(
                `완공된 포탑 ${economy.turretCount}기 · 최대 ${powerRate(economy.turretCapacityPerSecond)}`,
                `${economy.turretCount} built turrets · Up to ${powerRate(economy.turretCapacityPerSecond)}`,
            ),
        );
        capacity.hidden = economy.turretCount === 0;
    }

    #buildResourceDetails(kind, tr, refresh) {
        const $ = this.#element;
        $('locate-resource').parentElement.hidden = kind === 'combat';
        if (kind === 'combat') {
            DomValue.setText($('resource-title'), tr('마을 전투력', 'Combat strength'));
            $('resource-body').innerHTML = `
            <div class="resource-facts">
                <span>${tr('현재 전투력', 'Current strength')}<b id="detail-combat-current"></b></span>
                <span>${tr('완편 시', 'Full strength')}<b id="detail-combat-full"></b></span>
            </div>
            <p><b>${tr('병력 / 정원', 'Units / capacity')}</b><br><span id="detail-combat-roles"></span></p>
            <details><summary>${tr('전투력 계산 기준', 'How strength is estimated')}</summary>
            <p class="resource-note">${tr(
                '병력과 전투 시설을 합친 추정치예요. 레이더는 현재 전투력을 필드 IC의 완편 전투력과 비교해요. 병종 상성과 범위 공격에 따라 결과가 달라져요.',
                'Estimated from squads and combat facilities. Radar compares your current strength with a field IC at full strength. Unit matchups and area attacks can change the outcome.',
            )}</p></details>`;
            return;
        }
        const parts = kind === 'parts';
        DomValue.setText(
            $('resource-title'),
            parts ? tr('부품 채굴과 회수', 'Mining and collection') : tr('전류 수급', 'Power balance'),
        );
        DomValue.setText(
            $('locate-resource'),
            parts ? tr('가까운 부품 보기', 'Show nearby salvage') : tr('마을 공급원 보기', 'Show power sources'),
        );
        $('resource-body').innerHTML = parts
            ? `
        <div class="resource-flow"><span>${GameIcons.svg('parts')}<b>${tr('채굴·전리품', 'Mine & loot')}</b></span><i>›</i><span>${GameIcons.svg('swarm')}<b id="detail-hauling"></b></span><i>›</i><span>${GameIcons.svg('chip')}<b>${tr('마을 입고', 'Delivery')}</b></span></div>
        <div class="resource-facts"><span>${tr('운반 중', 'In transit')}<b id="detail-parts-in-transit"></b></span><span>${tr('회수 중인 일꾼', 'Working workers')}<b id="detail-working-workers"></b></span></div>
        <details><summary>${tr('일꾼·회수 방식', 'Workers and collection')}</summary>
        <p id="detail-mining" class="resource-note"></p></details>`
            : `
        <div class="resource-facts">
            <span>${tr('전류 상태', 'Power status')}<b id="detail-power-status"></b></span>
            <span>${tr('공급', 'Supply')}<b id="detail-power-supply"></b></span>
        </div>
        <details id="resource-power-diagnostics">
        <summary>${tr('공급·소비 상세', 'Supply and usage details')}</summary>
        <dl class="power-breakdown">
            <div><dt>${tr('공급원', 'Supply sources')}<small id="detail-power-sources"></small></dt><dd id="detail-power-total"></dd></div>
            <div><dt>${tr('실제 소비', 'Actual use')}<small id="detail-power-window"></small><small id="detail-actual-sources"></small></dt><dd id="detail-power-spent"></dd></div>
            <div><dt>${tr('순증감', 'Net change')}<small id="detail-power-generation"></small></dt><dd id="detail-power-net"></dd></div>
            <div><dt>${tr('예상 소비', 'Est. use')}<small id="detail-demand-sources"></small><small id="detail-turret-capacity" hidden></small></dt><dd id="detail-power-demand"></dd></div>
        </dl></details>`;
        if (!parts)
            $('resource-power-diagnostics').ontoggle = () => {
                if (this.#focus === 'energy') refresh();
            };
    }
}
