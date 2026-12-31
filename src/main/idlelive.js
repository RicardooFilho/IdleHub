// Roda o IdleLive (pasta idlelive/, o painel de pontos da Twitch e da Kick) num
// processo separado: se ele cair, os jogos continuam rodando e ele volta sozinho.
//
// Usa a porta 3000, a mesma do IdleLive avulso. Assim o favorito "Enviar para o
// IdleLive" continua valendo e as duas versões nunca rodam juntas com os mesmos
// tokens (o refresh token da Twitch só vale uma vez).
const { app, utilityProcess } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

// IDLEHUB_IDLELIVE_PORT existe só para testar sem fechar o IdleLive avulso.
const PORT = Number(process.env.IDLEHUB_IDLELIVE_PORT) || 3000;
const RESTART_CODE = 75; // "Reiniciar servidor" do painel
const RETRY_BUSY_MS = 10000;
// Arquivos de dados do IdleLive (contas, tokens, canais, histórico). Nunca vão para o git.
// Chave que criptografa os arquivos com tokens (idlelive/src/secret.js), guardada com a proteção do Windows.
// Fica fora da pasta do IdleLive: copiar só aquela pasta não leva junto o que abre os tokens.
const KEY_FILE = 'idlelive-chave.bin';
const DATA_FILES = ['config.json', 'kick.json', 'points.json', 'lolidle.json', 'onepiece.json', 'digiidle.json', 'craftidle.json', 'narutoidle.json', 'stats.json', 'eventos.jsonl'];

// Empacotado, a pasta fica fora do .asar (asarUnpack), porque o IdleLive lê e grava arquivos nela.
const ROOT = path.join(__dirname, '..', '..', 'idlelive').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

// Mesma pasta? No Windows, maiúsculas e minúsculas não diferenciam.
function sameFolder(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

class IdleLive {
  // fork e portFree podem ser trocados (só nos testes); o app usa o utilityProcess e a checagem real.
  constructor({
    onChange = () => {},
    onReady = () => {},
    fork = (...a) => utilityProcess.fork(...a),
    portFree: checkPort = portFree,
    getSafeStorage = () => require('electron').safeStorage,
  } = {}) {
    this.fork = fork;
    this.getSafeStorage = getSafeStorage;
    // Senha da API do IdleLive (idlelive/src/auth.js): nova a cada vez que o IdleHub abre, só na memória.
    this.apiToken = crypto.randomBytes(32).toString('hex');
    this.portFree = checkPort;
    this.gen = 0; // sobe a cada stop(): um start() que ainda espera a porta percebe e desiste
    this.onChange = onChange;
    this.onReady = onReady;
    this.proc = null;
    this.status = 'stopped'; // stopped | starting | running | port-busy | crashed
    this.logs = [];
    this.failures = 0;
    this.timer = null;
    this.stopping = false;
  }

  get url() {
    return `http://127.0.0.1:${PORT}`;
  }

  get port() {
    return PORT;
  }

  // Endereço com a senha: o servidor troca por um cookie e tira a senha da barra de endereço.
  get panelUrl() {
    return `${this.url}/?auth=${this.apiToken}`;
  }

  // Chave dos arquivos com tokens, em hexadecimal, ou null se o Windows não deixar guardar com segurança (aí o
  // IdleLive grava como sempre gravou). Chave que não abre mais (Windows reinstalado) é trocada por uma nova:
  // os arquivos antigos ficam guardados de lado e as contas precisam ser vinculadas de novo.
  dataKey() {
    let ss;
    try {
      ss = this.getSafeStorage();
      if (!ss?.isEncryptionAvailable()) return null;
    } catch {
      return null;
    }
    const file = path.join(process.env.IDLEHUB_DATA || app.getPath('userData'), KEY_FILE);
    if (fs.existsSync(file)) {
      try {
        const key = ss.decryptString(fs.readFileSync(file));
        if (/^[0-9a-f]{64}$/.test(key)) return key;
      } catch {}
      this.pushLog('A chave dos tokens do IdleLive não abriu neste Windows. As contas da Twitch e da Kick precisam ser vinculadas de novo.');
    }
    try {
      const key = crypto.randomBytes(32).toString('hex');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, ss.encryptString(key));
      fs.renameSync(`${file}.tmp`, file);
      return key;
    } catch {
      return null;
    }
  }

  dataDir() {
    return process.env.IDLEHUB_IDLELIVE_DATA || path.join(app.getPath('userData'), 'idlelive');
  }

  hasData() {
    return ['points.json', 'kick.json', 'lolidle.json', 'onepiece.json', 'digiidle.json', 'craftidle.json', 'narutoidle.json'].some((f) => fs.existsSync(path.join(this.dataDir(), f)));
  }

  setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    if (s === 'running') {
      this.failures = 0;
      this.onReady();
    }
    this.onChange();
  }

  pushLog(chunk) {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (!line.trim()) continue;
      this.logs.push(line);
      if (/Painel em http/.test(line)) this.setStatus('running');
    }
    if (this.logs.length > 200) this.logs.splice(0, this.logs.length - 200);
    this.onChange();
  }

  schedule(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.start(), ms);
  }

  async start() {
    clearTimeout(this.timer);
    if (this.proc || this.stopping) return;
    const gen = this.gen;
    // Logo depois de reiniciar, o processo antigo ainda pode estar soltando a porta: espera um pouco antes
    // de concluir que é outro IdleLive aberto.
    let free = await this.portFree(PORT);
    for (let i = 0; !free && i < 10 && this.gen === gen; i++) {
      await new Promise((r) => setTimeout(r, 500));
      free = await this.portFree(PORT);
    }
    // stop() chamado enquanto esperava a porta vence: não sobe o processo.
    if (this.proc || this.stopping || this.gen !== gen) return;
    if (!free) {
      // Normalmente é o IdleLive avulso (janela preta do iniciar.bat) aberto. Tenta de novo sozinho.
      this.setStatus('port-busy');
      return this.schedule(RETRY_BUSY_MS);
    }
    fs.mkdirSync(this.dataDir(), { recursive: true });
    this.setStatus('starting');
    const proc = this.fork(path.join(ROOT, 'server.js'), [], {
      cwd: ROOT,
      stdio: 'pipe',
      serviceName: 'IdleLive',
      env: {
        ...process.env,
        PORT: String(PORT),
        IDLELIVE_DATA_DIR: this.dataDir(),
        IDLELIVE_EMBEDDED: '1',
        IDLELIVE_API_TOKEN: this.apiToken,
        ...((key) => (key ? { IDLELIVE_DATA_KEY: key } : {}))(this.dataKey()),
      },
    });
    this.proc = proc;
    proc.stdout?.on('data', (d) => this.pushLog(d));
    proc.stderr?.on('data', (d) => this.pushLog(d));
    proc.on('exit', (code) => {
      if (this.proc !== proc) return;
      this.proc = null;
      if (this.stopping) return this.setStatus('stopped');
      if (code === RESTART_CODE) return this.start();
      this.failures++;
      this.pushLog(`IdleLive fechou (código ${code}). Abrindo de novo…`);
      this.setStatus('crashed');
      this.schedule(Math.min(60000, 3000 * 2 ** (this.failures - 1)));
    });
  }

  stop() {
    clearTimeout(this.timer);
    this.gen++;
    const proc = this.proc;
    if (!proc) {
      this.setStatus('stopped');
      return Promise.resolve();
    }
    this.stopping = true;
    return new Promise((resolve) => {
      let finished = false;
      let giveUp = null;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(giveUp);
        this.stopping = false;
        resolve();
      };
      proc.once('exit', done);
      proc.kill();
      giveUp = setTimeout(done, 5000);
    });
  }

  async restart() {
    await this.stop();
    await this.start();
  }

  // Copia os dados de uma pasta do IdleLive avulso (contas, tokens, canais, histórico).
  // O avulso precisa estar fechado: os dois renovando o mesmo token derrubariam as contas.
  async importFrom(folder) {
    const dir = this.dataDir();
    // Importar da própria pasta renomearia os arquivos e depois não teria o que copiar.
    if (sameFolder(folder, dir)) return { ok: false, error: 'Essa já é a pasta do IdleLive no IdleHub. Escolha a pasta do IdleLive avulso.' };
    const found = DATA_FILES.filter((f) => fs.existsSync(path.join(folder, f)));
    if (!found.length) return { ok: false, error: 'Essa pasta não tem dados do IdleLive (points.json, kick.json…).' };
    await this.stop();
    if (!(await this.portFree(PORT))) {
      await this.start();
      return { ok: false, error: 'O IdleLive avulso ainda está aberto. Feche a janela preta dele e tente de novo.' };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const renamed = []; // [original, cópia de segurança]
    const copied = [];
    try {
      fs.mkdirSync(dir, { recursive: true });
      for (const f of DATA_FILES) {
        const dest = path.join(dir, f);
        // Guarda o que já existia, por segurança.
        if (!fs.existsSync(dest)) continue;
        const backup = `${dest}.antes-da-importacao-${stamp}`;
        fs.renameSync(dest, backup);
        renamed.push([dest, backup]);
      }
      for (const f of found) {
        const dest = path.join(dir, f);
        copied.push(dest);
        fs.copyFileSync(path.join(folder, f), dest);
      }
    } catch (e) {
      // Desfaz tudo: o que já foi copiado sai e os dados antigos voltam, e o IdleLive religa com eles.
      for (const dest of copied) {
        try { fs.rmSync(dest, { force: true }); } catch {}
      }
      for (const [dest, backup] of renamed.reverse()) {
        try { fs.renameSync(backup, dest); } catch {}
      }
      await this.start();
      return { ok: false, error: `Não consegui importar (${e.code || e.message}). Seus dados do IdleHub continuam como estavam.` };
    }
    this.logs = [];
    await this.start();
    return { ok: true, files: found };
  }

  snapshot() {
    return { status: this.status, url: this.url, port: PORT, hasData: this.hasData(), logs: this.logs.slice(-30) };
  }
}

module.exports = { IdleLive, DATA_FILES, sameFolder };
