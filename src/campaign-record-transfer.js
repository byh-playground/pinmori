import { isOutdatedCampaignSave, restoreGame } from '@game/sim';

// The browser file surface owns validation, confirmation and URL lifetime.
// The existing campaign save and scene owners remain the authoritative data path.
export class CampaignRecordTransfer {
    #document;
    #ports;
    constructor(document, ports) {
        this.#document = document;
        this.#ports = ports;
    }
    bind() {
        this.#ports.element('export-button').onclick = () => this.exportRecord();
        this.#ports.element('import-button').onclick = () => this.#ports.element('import-file').click();
        this.#ports.element('import-file').onchange = () => this.importRecord();
    }
    async exportRecord() {
        const source = this.#ports.source();
        if (!source) {
            this.#ports.toast(this.#ports.tr('아직 저장할 원정이 없어요.', 'There is no expedition to export.'), true);
            return;
        }
        const data = {
            game: 'pin-village',
            version: 1,
            ...await this.#ports.campaignSaveRecord(),
        };
        const link = this.#document.createElement('a');
        const url = URL.createObjectURL(
            new Blob([JSON.stringify(data)], { type: 'application/json' }),
        );
        link.href = url;
        link.download = 'pinmori-save.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.#ports.toast(this.#ports.tr('원정 기록을 내보냈어요.', 'Expedition exported.'));
    }
    async importRecord() {
        const file = this.#ports.element('import-file').files[0];
        this.#ports.element('import-file').value = '';
        if (!file) return;
        try {
            // Six populated boards can exceed 5 MB even without expansions.
            if (file.size > 64 * 1024 * 1024)
                throw new Error(this.#ports.tr('기록 파일이 너무 큽니다.', 'Save file is too large.'));
            const data = JSON.parse(await file.text());
            if (data.game !== 'pin-village' || data.version !== 1)
                throw new Error(this.#ports.tr('핀모리 기록 파일이 아닙니다.', 'This is not a Pinmori save.'));
            if (isOutdatedCampaignSave(data.campaign))
                throw new Error(this.#ports.outdatedCampaignMessage());
            restoreGame(data.campaign);
            if (
                !(await this.#ports.confirmAction(
                    this.#ports.tr('이 기록을 불러올까요?', 'Import this expedition?'),
                    this.#ports.tr(
                        '해금한 도전 과제는 합쳐집니다. 가져온 원정 진행을 보관하려면 설정에서 지금 저장을 누르세요.',
                        'Challenge unlocks will be combined. Save the imported expedition manually in Settings.',
                    ),
                ))
            )
                return;
            this.#ports.element('result-overlay').hidden = true;
            this.#ports.launchCampaign(data.campaign, data.firstExpeditionGuideComplete);
            this.#ports.toast(this.#ports.tr('원정 기록을 불러왔어요.', 'Expedition imported.'));
        } catch (error) {
            this.#ports.toast(error.message, true);
        }
    }
}
