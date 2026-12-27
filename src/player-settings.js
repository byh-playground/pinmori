// Local user preferences own a detached, serializable record. Preserve extra fields
// on load so a round trip never truncates a compatible saved preference.
export class PlayerSettings {
    #record;
    constructor(systemReducedMotion) {
        this.#record = { volume: 45, musicVolume: 30, muted: false, language: 'ko',
            reducedMotion: systemReducedMotion, guideOff: false };
    }
    get volume() { return this.#record.volume; }
    get musicVolume() { return this.#record.musicVolume; }
    get muted() { return this.#record.muted; }
    get language() { return this.#record.language; }
    get guideOff() { return this.#record.guideOff; }
    get reducedMotion() { return this.#record.reducedMotion; }

    setVolume(level) { this.#record.volume = level; }
    setMusicVolume(level) { this.#record.musicVolume = level; }
    toggleMute() { this.#record.muted = !this.#record.muted; }
    selectLanguage(language) { this.#record.language = language; }
    setGuideOff(disabled) { this.#record.guideOff = disabled; }
    setReducedMotion(enabled) { this.#record.reducedMotion = enabled; }
    restore(record) { this.#record = { ...this.#record, ...record }; }
    snapshot() { return { ...this.#record }; }
}
