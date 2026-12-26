// Lab equipment silhouettes, on the same 48 by 42 canvas for the deck and the build menu.
export const machineIcons = {
    ram: `<path d="m4 10 17 4v21L4 31Z" fill="#506b89"/>
        <path d="m7 15 10 2v4L7 19Zm0 9 10 2v4L7 28Z" fill="#c0e6f1"/>
        <path d="M10 4 31 7l14 15-14 15-21 2 9-17Z" fill="#e99534"/>
        <path d="m10 4 21 3 14 15H19Z" fill="#ffd565"/>
        <path d="M19 9 30 11l10 11-10 11-11 2 7-13Z" fill="#3b5279"/>
        <path d="M26 14l8 8-8 8" stroke="#fffbd2" fill="none" stroke-width="3"/>
        <path d="m32 7 13 15-13 15" stroke="#fff6cf" fill="none" stroke-width="2.5"/>`,
    boost: `<path d="m13 16 9 8-20 15Z" fill="#3fe0f2" stroke="#296282"/>
        <path d="m16 18 4 4-11 9Z" fill="#fff" stroke="none"/>
        <path d="m18 10 19 17-7 6-18-17Z" fill="#8ea6c5"/>
        <path d="m15 11 10-9 20 18-10 10Z" fill="#608edb"/>
        <path d="m15 11 10-9 7 6-10 10Z" fill="#b0d6ff"/>
        <path d="m16 7 23 21-4 4L12 11Z" fill="#ffcd65"/>
        <path d="m31 14 6 5m-9-2 6 5" stroke="#a2fcff" stroke-width="2.5"/>`,
    saw: `<path d="m24 1 4 6 8-3-1 7 8 1-5 6 7 5-7 2 2 8-8-1-2 8-6-5-7 5-2-8-8 1 2-8-7-3 7-5-4-7 8 1 1-8 7 4Z" fill="#e3f5fa"/>
        <circle cx="24" cy="21" r="13" fill="#829eb9"/>
        <circle cx="24" cy="21" r="9" fill="#ffca5e"/>
        <circle cx="24" cy="21" r="4" fill="#405f84"/>
        <path d="m18 12 8-1m8 9-2 7m-12 4-6-6" fill="none" stroke="#fff" stroke-width="2"/>`,
    vertical: `<path d="M6 29h30l7 6-7 4H7Z" fill="#4b739c"/>
        <g transform="rotate(18 23 21)">
        <path d="m23 1 5 5 5-1 1 7 4 2-2 6 2 5-6 5-1 6-5-1-6 5-4-6-5-1v-7l-4-4 4-7-1-5 5-1 3-6Z" fill="#d5f7ff"/>
        <ellipse cx="23" cy="20" rx="10" ry="14" fill="#3c6693"/>
        <ellipse cx="23" cy="20" rx="7" ry="10" fill="#58ead7"/>
        <ellipse cx="23" cy="20" rx="3" ry="5" fill="#1b4559"/>
        </g>
        <path d="M6 32 21 17l6 4-16 16Z" fill="#ffc054"/>
        <path d="M42 20V5m-5 5 5-5 5 5" stroke="#267f95" stroke-width="3" fill="none"/>`,
    flip: `<path d="M3 29h35l6 7H3Z" fill="#66819d"/>
        <path d="m9 30 13-13 6 4-10 10Z" fill="#9cd3e5"/>
        <path d="m14 27 9-8" stroke="#fff" stroke-width="2.5"/>
        <path d="m5 28 28-17 11 5-31 18Z" fill="#fac453"/>
        <path d="m13 34 31-18v5L14 38Z" fill="#c87928"/>
        <path d="m11 27 24-14" stroke="#fff2af" stroke-width="2"/>
        <path d="m23 19 6 4m-12 0 6 4" stroke-width="3"/>
        <circle cx="9" cy="32" r="6" fill="#cee3f2"/>
        <circle cx="9" cy="32" r="2" fill="#5579a4"/>
        <path d="M6 21Q8 7 23 6m-6-4 6 4-5 5" fill="none" stroke="#45d7b0" stroke-width="3"/>`,
    hammer: `<path d="m5 32 19-21 6 6-19 21Z" fill="#ffbc4e"/>
        <path d="m9 31 15-16" stroke="#ffeeb0" stroke-width="2.5"/>
        <path d="m17 9 8-7 17 17-7 8Z" fill="#8fa8c6"/>
        <path d="m19 9 6-6 17 16-5 4Z" fill="#d3edff"/>
        <path d="m32 25 9-10 5 6-9 9Z" fill="#ff704d"/>
        <path d="m15 8 7-7 4 3-8 8Z" fill="#6385ac"/>
        <circle cx="27" cy="14" r="4" fill="#3b5675"/>
        <path d="m23 31 6 3m5-1-1 6m6-5 6-2" stroke="#ffb136" stroke-width="3"/>`,
    claw: `<path d="M2 16h16v10H2Z" fill="#7796b0"/>
        <path d="m8 19 9-14 19-3 9 11-11-4-12 3-6 10Z" fill="#7af7d3"/>
        <path d="m8 23 9 14 19 3 9-11-11 4-12-3-6-10Z" fill="#36bcae"/>
        <circle cx="13" cy="21" r="7" fill="#ddb54b"/>
        <circle cx="13" cy="21" r="3" fill="#fff6c2"/>
        <path d="m25 16 7-3 8 3v10l-8 3-7-3Z" fill="#db914d"/>
        <path d="m25 16 7 3 8-3-8-3Z" fill="#ffe7a9"/>
        <path d="M32 19v10" stroke="#ffcf70" stroke-width="2.5"/>`,
    crusher: `<path d="M4 13h11v20H4Z" fill="#6b83a2"/>
        <path d="m8 24 6-21 21 1 10 7-4 11-7-10-14-1-4 16Z" fill="#f47e57"/>
        <path d="m17 5 15 1 9 5" fill="none" stroke="#ffdca6" stroke-width="2.6"/>
        <path d="M10 27h13l3 5 10 1 6-8 3 10-8 4H8Z" fill="#91b8d6"/>
        <path d="m22 12 3 7 4-7m-3 20 5-7 3 7" fill="#fff"/>
        <circle cx="10" cy="28" r="7" fill="#ffd16d"/>
        <circle cx="10" cy="28" r="3" fill="#5074a4"/>`,
    ring: `<path d="M4 19v7a20 11 0 0 0 40 0v-7Z" fill="#7a82c1"/>
        <ellipse cx="24" cy="19" rx="20" ry="11" fill="#d4deff"/>
        <ellipse cx="24" cy="19" rx="14" ry="7" fill="#38476e"/>
        <path d="m15 19 2-9 8-4 8 4 1 9-9 4Z" fill="#79cde5"/>
        <path d="m17 10 8 4 8-4-8-4Z" fill="#e8fffa"/>
        <path d="M25 14v8M6 24v6l7 4v-6Zm30 4v6l6-4v-6Z" fill="#ffc15d"/>
        <path d="M2 14Q5 6 14 5l-3-3m3 3-3 4m35 17q-3 10-14 12l4 2m-4-2 2-4" fill="none" stroke="#f2b549" stroke-width="2.6"/>`,
    wire: `<path d="M3 15h14v22H3z" fill="#7190ab"/>
        <path d="M8 15h12v22H8z" fill="#acc4d9"/>
        <path d="M16 9h10v26H16z" fill="#436888"/>
        <path d="M19 12v19m4-19v19" stroke="#bfdfec"/>
        <ellipse cx="15" cy="24" rx="10" ry="14" fill="#eeb041"/>
        <ellipse cx="15" cy="24" rx="6" ry="9" fill="#486883"/>
        <ellipse cx="14" cy="24" rx="3" ry="5" fill="#c5fbff"/>
        <path d="M22 12 37 7v8q10 5 4 12t-10-7l5 4" stroke="#25384e" stroke-width="8"/>
        <path d="M22 12 37 7v8q10 5 4 12t-10-7l5 4" stroke="#d5f7f5" stroke-width="4"/>
        <rect x="32" y="4" width="10" height="8" rx="2" fill="#efb343"/>`,
    drum: `<path d="m11 8 25 4 1 23-27-4A8 12 0 0 1 11 8Z" fill="#41628c"/>
        <path d="m10 8 24 4-3 6-26-4Z" fill="#82cfef"/>
        <path d="m5 18 24 4M7 24l22 3" stroke="#e1f4ff" stroke-width="3"/>
        <path d="m14 5 16 2v6l-16-2Zm-2 22 15 3v7l-15-2Z" fill="#ffb647"/>
        <ellipse cx="36" cy="23" rx="9" ry="12" fill="#7b99c0"/>
        <ellipse cx="36" cy="23" rx="6" ry="8" fill="#3c5878"/>
        <ellipse cx="36" cy="23" rx="3" ry="4" fill="#f0bb57"/>
        <path d="M39 4q5 2 6 7m-5-2 5 2 1-5" stroke="#b8ffdf" stroke-width="2.6"/>`,
    bar: `<path d="M4 20A20 13 0 0 1 27 7m-4-4 4 4-6 3M44 22A20 13 0 0 1 21 35m5 4-5-4 6-3" stroke="#a5fbe2" stroke-width="2.5"/>
        <path d="m4 29 35-22 5 7-35 22Z" fill="#aecde5"/>
        <path d="M3 29 11 23l6 9-8 6ZM31 10l8-6 7 10-9 6Z" fill="#ff9960"/>
        <circle cx="24" cy="21" r="8" fill="#52749a"/>
        <circle cx="24" cy="21" r="4" fill="#ffe7a6"/>`,
    arm: `<path d="M5 36v-9l12-19 15 6 9 12-6 3-8-10-8-3-7 14v6Z" fill="#f1a242"/>
        <path d="m9 27 10-16 10 5" stroke="#ffefa9" stroke-width="2.7"/>
        <path d="M2 32h16v6H2z" fill="#9cb6cb"/>
        <path d="M31 21h12v6h-12z" fill="#254676"/>
        <path d="M30 26h15v10H30z" fill="#f5a635"/>
        <path d="M28 30h6v6h-6zM33 31h4v7h-4zM37 31h4v7h-4zM41 31h4v7h-4z" fill="#ffd569"/>
        <path d="m38 35 7-8" stroke="#fff" stroke-width="2.7"/>
        <g fill="#5876a0">
        <circle cx="10" cy="29" r="5"/><circle cx="18" cy="11" r="6"/><circle cx="30" cy="16" r="5"/>
        </g>
        <path d="M10 29h.1M18 11h.1M30 16h.1" stroke="#f2fbff" stroke-width="4"/>`,
};
