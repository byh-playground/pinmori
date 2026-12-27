import { PNG } from 'pngjs';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { GIANTS } from '../../src/giants.js';

const ids = Object.keys(GIANTS).map(Number);
const { outputFiles } = await build({
    stdin: {
        contents: `
        import { giantPart, walkerParts, strikeParts } from '../../src/giant-parts.js';
        import { jointModel } from './joints.js';
        import { THREE } from './kit.js';
        import { models as a } from './models-a.js';
        import { models as b } from './models-b.js';
        import { models as c } from './models-c.js';
        import { models as d } from './models-d.js';
        window.bossArt = { THREE, giantPart, walkerParts, strikeParts, jointModel, models:{...a,...b,...c,...d} };`,
        resolveDir: import.meta.dirname,
    },
    bundle: true, write: false,
});
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});
const side = 128;
const width = side * 10, height = side * ids.length;
const maps = ['albedo','normal','ormh','emissive'];
const pixels = maps.map(() => Buffer.alloc(width * height * 4));
try {
    const page = await browser.newPage();
    page.on('pageerror', console.error);
    await page.addScriptTag({content:outputFiles[0].text});
    await page.exposeFunction('storeRow', (row, pass, bytes) => {
        const strip = Buffer.from(bytes, 'base64');
        if (strip.length !== width * side * 4) throw Error('Incomplete material strip');
        strip.copy(pixels[pass], row * strip.length);
    });
    await page.evaluate(async ({ids,side}) => {
        const { THREE: T, giantPart, walkerParts, strikeParts, jointModel, models } = window.bossArt;
        if (Object.keys(models).join() !== ids.join()) throw Error('Catalog mismatch');
        // One depth test for all channels. No lights, tone mapping or shadows.
        const gl = new T.WebGLRenderer({alpha:true});
        const dim = side * 2;
        const target = new T.WebGLRenderTarget(dim,dim,{count:4});
        gl.setRenderTarget(target);
        const scene = new T.Scene();
        const camera = new T.OrthographicCamera(-1,1,1,-1,.1,80);
        camera.position.set(.55,.44,1).normalize().multiplyScalar(22);
        camera.lookAt(0,0,0);
        camera.updateMatrixWorld();
        const depthSpan = new T.Vector2();
        const converted = new Map();
        function surface(material) {
            if (converted.has(material)) return converted.get(material);
            const color = material.color.clone().convertLinearToSRGB();
            const glow = material.isMeshBasicMaterial ? color.clone() :
                material.emissive.clone().multiplyScalar(material.emissiveIntensity).convertLinearToSRGB();
            const shader = new T.ShaderMaterial({
                glslVersion: T.GLSL3,
                transparent: material.transparent, depthWrite: material.depthWrite, side: material.side,
                uniforms: {
                    pigment:{value:color}, emission:{value:glow}, span:{value:depthSpan},
                    finish:{value:new T.Vector3(material.roughness ?? .6, material.metalness ?? 0, material.opacity)},
                },
                vertexShader:`
                    out vec3 viewNormal;
                    out float height;
                    uniform vec2 span;
                    void main(){
                        vec4 point = modelViewMatrix * vec4(position,1.);
                        viewNormal = normalMatrix * normal;
                        height = (point.z - span.x) / span.y;
                        gl_Position = projectionMatrix * point;
                    }`,
                fragmentShader:`
                    in vec3 viewNormal;
                    in float height;
                    uniform vec3 pigment, emission, finish;
                    layout(location=0) out vec4 albedo;
                    layout(location=1) out vec4 orientation;
                    layout(location=2) out vec4 properties;
                    layout(location=3) out vec4 emissive;
                    void main(){
                        vec3 n = normalize(viewNormal) * (gl_FrontFacing ? 1. : -1.);
                        albedo = vec4(pigment,finish.z);
                        orientation = vec4(n * .5 + .5,finish.z);
                        properties = vec4(finish.xy,height,finish.z);
                        emissive = vec4(emission,finish.z);
                    }`,
            });
            converted.set(material,shader);
            return shader;
        }
        const raw = new Uint8Array(dim * dim * 4);
        const strips = Array.from({length:4},()=>new Uint8ClampedArray(side*side*10*4));
        function capture(frame,pass) {
            gl.readRenderTargetPixels(target,0,0,dim,dim,raw,undefined,pass);
            const dst = strips[pass];
            const empty = [[0,0,0,0],[128,128,255,255],[255,160,0,0],[0,0,0,255]][pass];
            // Resolve 2x2 coverage before encoding. Never premultiply normals,
            // material values or emissive RGB by the sprite's alpha.
            for (let y=0;y<side;y++) for(let x=0;x<side;x++) {
                const p = ((dim - 2 - y*2)*dim + 2*x)*4;
                const i = (y*side*10 + frame*side + x)*4;
                const sum = c => raw[p+c]+raw[p+4+c]+raw[p+dim*4+c]+raw[p+dim*4+4+c];
                const a = sum(3);
                if(!a) {dst.set(empty,i);continue;}
                const k = 255 / a;
                if (pass===2) {
                    dst[i]=255;
                    dst[i+1]=sum(0)*k;
                    dst[i+2]=sum(1)*k;
                    dst[i+3]=sum(2)*k;
                } else {
                    for(let c=0;c<3;c++) dst[i+c]=sum(c)*k;
                    dst[i+3]=pass===0 ? a/4 : 255;
                }
            }
        }
        // First and last cells are complete portraits. Walking parts share
        // the same material passes as the body, without a second atlas.
        function makePose(id, f) {
            const root = new T.Group();
            const part = f > 0 && f < 9;
            const walker = walkerParts[id];
            const kind = giantPart(id,f);
            if (kind==='joint') {
                const limb = jointModel(id,f);
                limb.quaternion.copy(camera.quaternion);
                return limb;
            }
            const segment = kind==='segment';
            root.userData.chassis = segment || Boolean(walker && part && !kind);
            const split = !!strikeParts[id] && id !== 10;
            root.userData.detached = split && part && !kind;
            root.userData.weapon = kind === 'strike' || kind === 'tailLink';
            const phase = walker ? (f - 1) * Math.PI / 3 :
                split ? (f - 1) * Math.PI * 2 / 5 : f * Math.PI / 4;
            const attack = (walker || split) && f===7 ? 2 : Math.max(0,f-7);
            models[id](root, f===0 || (f>=7 && (walker || split)) || f>=8 ? 0 : phase, attack);
            if (kind) {
                const node = segment ? root.children[f<=5 ? 6 : 5] : root.getObjectByName(kind);
                if (!node) throw Error('Missing '+kind+' in giant '+id);
                const piece = new T.Group();
                piece.add(node);
                node.position.set(0,0,0);
                if (root.userData.weapon) {
                    // Orient consistently in the camera plane before extracting
                    // pigment, normals and depth. Positions are set by the sim.
                    piece.quaternion.copy(camera.quaternion);
                    if (kind === 'tailLink') {
                        node.children.find(c => c.isGroup).removeFromParent();
                        node.rotation.set(0, 0, -Math.PI/2);
                    } else switch (id) {
                        case 1: case 15: node.rotation.set(.38, 0, Math.PI/2, 'ZXY'); break;
                        case 6: node.rotation.set(0, 0, 0); node.scale.x *= -1; break;
                        case 9: node.rotation.set(1.12, 0, 0); break;
                        case 11: node.rotation.set(.16, .29, 0); break;
                        case 17: node.rotation.set(0, Math.PI/2, 0); break;
                        case 19: node.rotation.set(0, 0, -Math.PI/2); break;
                    }
                }
                if (segment) {
                    // Five head bearings and three symmetric dorsal plates.
                    const bearing = f<=5 ? f-1 : f-6;
                    node.rotation.set(0,Math.atan(.55) - Math.PI + bearing * Math.PI / 4,0);
                }
                piece.userData.independent = true;
                return piece;
            }
            return root;
        }
        const v = new T.Vector3(), m = new T.Matrix4();
        for (const [row,id] of ids.entries()) {
            const bounds = new T.Box3();
            const frames = Array.from({length:10}, (_, f) => {
                const root = makePose(id,f);
                const local = root.userData.bounds = root.userData.independent ? new T.Box3() : bounds;
                root.updateMatrixWorld();
                root.traverse(o=>{
                    if (!o.isMesh) return;
                    o.material = surface(o.material);
                    const p = o.geometry.attributes.position;
                    m.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
                    for(let i=0;i<p.count;i++) local.expandByPoint(v.fromBufferAttribute(p,i).applyMatrix4(m));
                });
                return root;
            });
            for(const [f,root] of frames.entries()){
                const bounds = root.userData.bounds;
                const {x,y} = bounds.getCenter(new T.Vector3());
                const size = bounds.getSize(new T.Vector3());
                const r = Math.max(size.x,size.y)*(root.userData.independent ? .80 : .526);
                if (!Number.isFinite(r) || r <= 0) throw Error('Bad model ' + id);
                Object.assign(camera,{left:x-r,right:x+r,top:y+r,bottom:y-r});
                camera.updateProjectionMatrix();
                depthSpan.set(bounds.min.z, size.z);
                scene.add(root);
                gl.render(scene,camera);
                for(let pass=0;pass<4;pass++) capture(f,pass);
                scene.remove(root);
                root.traverse(o=>o.geometry?.dispose());
            }
            // Estimate local occlusion from recesses, independent of key direction.
            const [albedo,,ormh] = strips;
            const stride = 4*side*10;
            for(let i=0;i<ormh.length;i+=4) {
                if(!albedo[i+3]) continue;
                const z = i+3;
                let covered = 0;
                for(const d of [-4,4,-stride,stride,-12,12,-3*stride,3*stride])
                    if(albedo[z+d]) covered += Math.max(0,ormh[z+d]-ormh[z]-4);
                ormh[i] = 255 - Math.min(92,covered*.44);
            }
            for(const [pass,strip] of strips.entries()) {
                let binary = '';
                for(let j=0;j<strip.length;j+=16384)
                    binary += String.fromCharCode(...strip.subarray(j,j+16384));
                await window.storeRow(row,pass,btoa(binary));
            }
        }
        target.dispose();
        gl.dispose();
    }, {ids,side});
    for (const [i,name] of maps.entries()) {
        const file = new URL('../../assets/giants-'+name+'.png',import.meta.url);
        const png = PNG.sync.write({width,height,data:pixels[i]});
        await writeFile(file,png);
        console.log(name,png.length);
    }
} finally {
    await browser.close();
}
