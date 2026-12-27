import { build } from 'esbuild';
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
import { GIANTS } from '../../src/giants.js';

const ids = Object.keys(GIANTS).map(Number);
const { outputFiles } = await build({
    stdin: {
        contents: `
        import { THREE } from './kit.js';
        import { models as a } from './models-a.js';
        import { models as b } from './models-b.js';
        import { models as c } from './models-c.js';
        import { models as d } from './models-d.js';
        window.bossArt = { THREE, models:{...a,...b,...c,...d} };`,
        resolveDir: import.meta.dirname,
    },
    bundle: true, write: false,
});
const browser = await chromium.launch({
    executablePath: process.env.PINMORI_CHROMIUM_PATH,
    args: ['--enable-unsafe-swiftshader'],
});
try {
    const page = await browser.newPage();
    page.on('pageerror', console.error);
    await page.addScriptTag({content:outputFiles[0].text});
    const data = await page.evaluate((ids) => {
        const { THREE: T, models } = window.bossArt;
        if (Object.keys(models).join() !== ids.join()) throw Error('Catalog mismatch');
        const side = 152;
        const out = document.createElement('canvas');
        out.width = side * 10;
        out.height = side * ids.length;
        const ctx = out.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        const gl = new T.WebGLRenderer({ alpha:true, antialias:true, preserveDrawingBuffer:true });
        gl.setSize(side * 2, side * 2);
        gl.shadowMap.enabled = true;
        gl.shadowMap.type = T.PCFSoftShadowMap;
        const scene = new T.Scene();
        const camera = new T.OrthographicCamera(-1,1,1,-1,.1,80);
        camera.position.set(.55,.44,1).normalize().multiplyScalar(22);
        camera.lookAt(0,0,0);
        camera.updateMatrixWorld();
        scene.add(new T.HemisphereLight(0xfff6f0,0xb3caed,1.35));
        function lamp(color, power, x,y,z) {
            const l = new T.DirectionalLight(color,power);
            l.position.set(x,y,z);
            scene.add(l);
            return l;
        }
        const key = lamp(0xfff0d8,2.45,-4,8,5);
        key.castShadow=true;
        key.shadow.mapSize.set(1024,1024);
        key.shadow.normalBias=.022;
        key.shadow.bias=-.0003;
        key.shadow.intensity=.60;
        lamp(0x9ac9ff,1.15,6,2,2);
        lamp(0xffefcf,3,1,5,-5);
        const v = new T.Vector3(), m = new T.Matrix4();
        for (const [row,id] of ids.entries()) {
            const bounds = new T.Box3();
            const frames = Array.from({length:10}, (_, f) => {
                const root = new T.Group();
                models[id](root, f<8 ? f*Math.PI/4 : 0, Math.max(0,f-7));
                root.updateMatrixWorld();
                root.traverse(o=>{
                    if (!o.isMesh) return;
                    o.castShadow = o.receiveShadow = !o.material.transparent;
                    const p = o.geometry.attributes.position;
                    m.multiplyMatrices(camera.matrixWorldInverse,o.matrixWorld);
                    for(let i=0;i<p.count;i++) bounds.expandByPoint(v.fromBufferAttribute(p,i).applyMatrix4(m));
                });
                return root;
            });
            const {x,y} = bounds.getCenter(new T.Vector3());
            const size = bounds.getSize(new T.Vector3());
            const r = Math.max(size.x,size.y)*.526;
            if (!Number.isFinite(r) || r <= 0) throw Error('Bad model ' + id);
            Object.assign(camera,{left:x-r,right:x+r,top:y+r,bottom:y-r});
            camera.updateProjectionMatrix();
            for(const [f,root] of frames.entries()){
                scene.add(root);
                gl.render(scene,camera);
                ctx.drawImage(gl.domElement,f*side,row*side,side,side);
                scene.remove(root);
                root.traverse(o=>o.geometry?.dispose());
            }
        }
        gl.dispose();
        return out.toDataURL('image/webp',.96).split(',')[1];
    }, ids);
    await writeFile(new URL('../../assets/giants.webp',import.meta.url),Buffer.from(data,'base64'));
    console.log('Baked',ids.length,'bosses with 10 poses each');
} finally {
    await browser.close();
}
