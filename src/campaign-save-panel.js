import { OUTDATED_SAVE } from '@game/sim';

export class CampaignSavePanel {
    #host;
    constructor(host) { this.#host = host; }
    outdatedCampaignMessage() {
        return this.#host.tr(OUTDATED_SAVE, 'Saves from an earlier version cannot be continued. Start a new expedition.');
    }

    syncSaveNotice() {
        let message = '';
        if (this.#host.slot.issue === 'conflict')
            message = this.#host.tr(
                '다른 탭에서 기록이 바뀌었어요. 새로고침해 최신 기록을 불러오세요.',
                'Progress changed in another tab. Reload to use the latest save.',
            );
        else if (this.#host.slot.issue === 'unreadable')
            message = this.#host.tr(
                '기존 기록을 읽을 수 없어 보존해 두었어요. 현재 원정은 설정에서 내보낼 수 있습니다.',
                'Your unreadable save was preserved. You can export your current expedition in Settings.',
            );
        else if (this.#host.slot.issue)
            message = this.#host.tr(
                '저장할 수 없어요. 설정에서 원정 기록을 내보낼 수 있습니다.',
                'Saving is unavailable. You can export your expedition in Settings.',
            );
        else if (this.#host.slot.outdated)
            message = this.outdatedCampaignMessage();
        this.#host.element('save-notice').hidden = !message;
        this.#host.element('save-notice').textContent = message;
        this.#host.element('storage-note').textContent =
            message ||
            (this.#host.slot.savedAt
                ? this.#host.tr(
                      `마지막 저장 ${new Date(this.#host.slot.savedAt).toLocaleString('ko-KR')}`,
                      `Last saved ${new Date(this.#host.slot.savedAt).toLocaleString('en-US')}`,
                  )
                : this.#host.tr(
                      '도전 과제 해금은 유지돼요. 원정 진행은 직접 저장하세요.',
                      'Challenge unlocks persist. Save expedition progress manually.',
                  ));
        return message;
    }

    saveError(error) {
        this.#host.slot.noteFailure(error);
        const message = this.syncSaveNotice();
        if (window.__pinVillageReady) this.#host.toast(message, true);
    }

    async askToRemoveOutdatedCampaign() {
        const yes = this.#host.element('confirm-yes');
        const previous = yes.textContent;
        yes.textContent = this.#host.tr('기록 삭제', 'Delete save');
        const decision = this.#host.confirmAction(
            this.#host.tr('이전 원정 기록을 삭제할까요?', 'Delete the old expedition?'),
            this.#host.tr('현재 버전과 호환되지 않아 이어 할 수 없어요. 원정 진행 기록만 삭제하고 설정은 유지합니다.',
                'This save is incompatible with the current version. Only expedition progress will be deleted. Settings will stay.')
        );
        this.#host.element('confirm-no').focus();
        const remove = await decision;
        yes.textContent = previous;
        if (!remove) return false;
        try {
            await this.#host.slot.removeOutdated();
            this.syncSaveNotice();
            this.#host.syncContinueButton();
            return true;
        } catch (error) {
            this.saveError(error);
            return false;
        }
    }

    async saveGame() {
        if (this.#host.campaignPending) {
            this.#host.toast(this.#host.tr('원정이 열린 뒤 저장하세요.', 'Wait for the expedition to load before saving.'), true);
            return;
        }
        if (this.#host.slot.issue) {
            this.#host.toast(this.syncSaveNotice(), true);
            return;
        }
        if (this.#host.slot.outdated && !(await this.askToRemoveOutdatedCampaign())) return;
        const button = this.#host.element('save-button');
        if (button.disabled || this.#host.campaignPending || this.#host.slot.issue) return;
        button.disabled = true;
        this.#host.frameWindow.requestSave();
        this.#host.frameMetrics.count('manualSave');
        try {
            const snapshot = this.#host.appScenes.campaign ? await this.#host.campaignSaveRecord() : null;
            const currentSettings = this.#host.settings.snapshot();
            await this.#host.slot.write(snapshot, currentSettings);
            this.syncSaveNotice();
            this.#host.frameWindow.commitSave();
            this.#host.toast(
                snapshot
                    ? this.#host.tr('원정 기록을 저장했어요.', 'Expedition saved.')
                    : this.#host.tr('설정을 저장했어요.', 'Settings saved.'),
            );
        } catch (error) {
            const kind = error.kind ?? error.code;
            if (kind === 'conflict' || kind === 'unreadable') this.saveError(error);
            else {
                console.error(error);
                this.#host.toast(this.#host.tr('저장하지 못했어요. 다시 시도하세요.', 'Save failed. Please try again.'), true);
            }
        } finally {
            button.disabled = false;
        }
    }
}
