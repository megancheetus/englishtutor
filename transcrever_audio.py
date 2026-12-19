"""Transcritor de áudio com Whisper.

Abra com:  python transcrever_audio.py

Motores:
  - GPU (whisper.cpp + Vulkan): usa a placa de vídeo (AMD, NVIDIA ou Intel) via whisper-cli.exe.
  - CPU (faster-whisper): roda no processador.
"""

import os
import queue
import re
import subprocess
import tempfile
import threading
import time
import tkinter as tk
import urllib.request
import wave
from pathlib import Path
from tkinter import filedialog, messagebox, scrolledtext, ttk

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

PASTA = Path(__file__).resolve().parent
WHISPER_CLI = PASTA / "whisper.cpp" / "build" / "bin" / "Release" / "whisper-cli.exe"
PASTA_MODELOS_GGML = PASTA / "whisper.cpp" / "models"
URL_MODELO_GGML = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-{}.bin"

MOTOR_GPU = "GPU (whisper.cpp + Vulkan)"
MOTOR_CPU = "CPU (faster-whisper)"

MODELOS = ["tiny", "base", "small", "medium", "large-v3-turbo", "large-v3"]
IDIOMAS = {
    "Detectar automaticamente": None,
    "Português": "pt",
    "Inglês": "en",
    "Espanhol": "es",
}
TIPOS_AUDIO = [
    ("Arquivos de áudio/vídeo", "*.mp3 *.wav *.m4a *.ogg *.opus *.flac *.aac *.wma *.mp4 *.mkv *.webm"),
    ("Todos os arquivos", "*.*"),
]
RE_SEGMENTO = re.compile(r"^\[(\d+):(\d+):(\d+(?:\.\d+)?) --> (\d+):(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$")


class Cancelado(Exception):
    pass


class App:
    def __init__(self, root: tk.Tk):
        self.root = root
        self.root.title("Transcritor de Áudio - Whisper")
        self.root.geometry("860x620")
        self.arquivo: Path | None = None
        self.modelos_cpu = {}  # cache: nome -> WhisperModel (faster-whisper)
        self.trabalhando = False
        self.cancelar_evt = threading.Event()
        self.processo: subprocess.Popen | None = None
        self.fila: queue.Queue = queue.Queue()
        self.root.after(50, self.processar_fila)

        topo = ttk.Frame(root, padding=10)
        topo.pack(fill="x")

        ttk.Button(topo, text="Selecionar áudio...", command=self.selecionar).grid(row=0, column=0, sticky="w")
        self.lbl_arquivo = ttk.Label(topo, text="Nenhum arquivo selecionado", foreground="gray")
        self.lbl_arquivo.grid(row=0, column=1, columnspan=5, sticky="w", padx=10)

        ttk.Label(topo, text="Motor:").grid(row=1, column=0, sticky="w", pady=(10, 0))
        motores = [MOTOR_GPU, MOTOR_CPU] if WHISPER_CLI.exists() else [MOTOR_CPU]
        self.cb_motor = ttk.Combobox(topo, values=motores, state="readonly", width=28)
        self.cb_motor.set(motores[0])
        self.cb_motor.grid(row=1, column=1, sticky="w", padx=10, pady=(10, 0))

        ttk.Label(topo, text="Modelo:").grid(row=1, column=2, sticky="w", pady=(10, 0))
        self.cb_modelo = ttk.Combobox(topo, values=MODELOS, state="readonly", width=15)
        self.cb_modelo.set("large-v3-turbo" if WHISPER_CLI.exists() else "small")
        self.cb_modelo.grid(row=1, column=3, sticky="w", padx=10, pady=(10, 0))

        ttk.Label(topo, text="Idioma:").grid(row=2, column=0, sticky="w", pady=(10, 0))
        self.cb_idioma = ttk.Combobox(topo, values=list(IDIOMAS), state="readonly", width=28)
        self.cb_idioma.set("Detectar automaticamente")
        self.cb_idioma.grid(row=2, column=1, sticky="w", padx=10, pady=(10, 0))

        self.var_tempos = tk.BooleanVar(value=False)
        ttk.Checkbutton(topo, text="Mostrar tempos", variable=self.var_tempos).grid(
            row=2, column=2, columnspan=2, sticky="w", pady=(10, 0)
        )

        botoes = ttk.Frame(root, padding=(10, 0))
        botoes.pack(fill="x")
        self.btn_transcrever = ttk.Button(botoes, text="Transcrever", command=self.iniciar)
        self.btn_transcrever.pack(side="left")
        self.btn_cancelar = ttk.Button(botoes, text="Cancelar", command=self.cancelar, state="disabled")
        self.btn_cancelar.pack(side="left", padx=(10, 0))
        self.btn_salvar = ttk.Button(botoes, text="Salvar .txt", command=self.salvar, state="disabled")
        self.btn_salvar.pack(side="left", padx=10)
        self.btn_copiar = ttk.Button(botoes, text="Copiar texto", command=self.copiar, state="disabled")
        self.btn_copiar.pack(side="left")

        self.progresso = ttk.Progressbar(root, mode="determinate", maximum=100)
        self.progresso.pack(fill="x", padx=10, pady=(10, 0))
        self.lbl_status = ttk.Label(root, text="Pronto.", padding=(10, 2))
        self.lbl_status.pack(fill="x")

        self.texto = scrolledtext.ScrolledText(root, wrap="word", font=("Segoe UI", 11))
        self.texto.pack(fill="both", expand=True, padx=10, pady=(0, 10))

        if not WHISPER_CLI.exists():
            self.status("whisper-cli.exe não encontrado: só o motor de CPU está disponível.")

    # ---------- ações da interface ----------
    def selecionar(self):
        caminho = filedialog.askopenfilename(title="Escolha o áudio", filetypes=TIPOS_AUDIO)
        if caminho:
            self.arquivo = Path(caminho)
            self.lbl_arquivo.config(text=str(self.arquivo), foreground="black")

    def iniciar(self):
        if self.trabalhando:
            return
        if not self.arquivo:
            messagebox.showwarning("Atenção", "Selecione um arquivo de áudio primeiro.")
            return
        self.trabalhando = True
        self.cancelar_evt.clear()
        self.btn_transcrever.config(state="disabled")
        self.btn_cancelar.config(state="normal")
        self.btn_salvar.config(state="disabled")
        self.btn_copiar.config(state="disabled")
        self.texto.delete("1.0", "end")
        self.progresso["value"] = 0
        args = (self.arquivo, self.cb_modelo.get(), IDIOMAS[self.cb_idioma.get()], self.var_tempos.get())
        alvo = self.transcrever_gpu if self.cb_motor.get() == MOTOR_GPU else self.transcrever_cpu
        threading.Thread(target=self.executar, args=(alvo, args), daemon=True).start()

    def cancelar(self):
        self.cancelar_evt.set()
        if self.processo and self.processo.poll() is None:
            self.processo.kill()
        self.status("Cancelando...")

    def salvar(self):
        padrao = self.arquivo.with_suffix(".txt").name if self.arquivo else "transcricao.txt"
        destino = filedialog.asksaveasfilename(
            defaultextension=".txt",
            initialfile=padrao,
            initialdir=self.arquivo.parent if self.arquivo else None,
            filetypes=[("Texto", "*.txt")],
        )
        if destino:
            Path(destino).write_text(self.texto.get("1.0", "end").strip() + "\n", encoding="utf-8")
            self.status(f"Salvo em {destino}")

    def copiar(self):
        self.root.clipboard_clear()
        self.root.clipboard_append(self.texto.get("1.0", "end").strip())
        self.status("Texto copiado para a área de transferência.")

    # ---------- helpers thread-safe ----------
    # A thread de trabalho nunca mexe na janela: ela põe funções nesta fila,
    # e a thread da janela as executa a cada 50 ms.
    def na_janela(self, func):
        self.fila.put(func)

    def processar_fila(self):
        try:
            while True:
                self.fila.get_nowait()()
        except queue.Empty:
            pass
        self.root.after(50, self.processar_fila)

    def status(self, msg: str):
        self.na_janela(lambda: self.lbl_status.config(text=msg))

    def adicionar(self, linha: str):
        def _add():
            self.texto.insert("end", linha + "\n")
            self.texto.see("end")
        self.na_janela(_add)

    def progresso_set(self, valor: float):
        self.na_janela(lambda: self.progresso.config(value=valor))

    def terminar(self, ok: bool):
        def _fim():
            self.trabalhando = False
            self.processo = None
            self.btn_transcrever.config(state="normal")
            self.btn_cancelar.config(state="disabled")
            tem_texto = bool(self.texto.get("1.0", "end").strip())
            if ok or tem_texto:
                self.btn_salvar.config(state="normal")
                self.btn_copiar.config(state="normal")
        self.na_janela(_fim)

    def executar(self, alvo, args):
        try:
            alvo(*args)
            self.terminar(True)
        except Cancelado:
            self.status("Cancelado.")
            self.terminar(False)
        except Exception as e:
            self.status("Erro na transcrição.")
            msg = str(e)
            self.na_janela(lambda: messagebox.showerror("Erro", msg))
            self.terminar(False)

    def checar_cancelado(self):
        if self.cancelar_evt.is_set():
            raise Cancelado()

    def mostrar_segmento(self, inicio: float, fim: float, texto: str, duracao: float, com_tempos: bool, extra=""):
        texto = texto.strip()
        if not texto:
            return
        if com_tempos:
            texto = f"[{fmt(inicio)} -> {fmt(fim)}] {texto}"
        self.adicionar(texto)
        pct = min(100, fim / max(duracao, 1) * 100)
        self.progresso_set(pct)
        self.status(f"Transcrevendo... {pct:.0f}%{extra}")

    # ---------- motor GPU: whisper.cpp + Vulkan ----------
    def transcrever_gpu(self, arquivo: Path, nome_modelo: str, idioma, com_tempos: bool):
        modelo = self.garantir_modelo_ggml(nome_modelo)

        self.status("Convertendo o áudio para WAV 16 kHz...")
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "audio.wav"
            duracao = converter_para_wav(arquivo, wav, self.cancelar_evt)
            self.checar_cancelado()

            cmd = [
                str(WHISPER_CLI),
                "-m", str(modelo),
                "-f", str(wav),
                "-l", idioma or "auto",
                "-t", str(max(1, (os.cpu_count() or 4) // 2)),
            ]
            self.status("Carregando o modelo na placa de vídeo...")
            inicio_t = time.time()
            self.processo = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )

            log_erro: list[str] = []
            info = {"gpu": "", "idioma": ""}

            def ler_stderr():
                for bruto in self.processo.stderr:
                    linha = bruto.decode("utf-8", errors="replace").rstrip()
                    log_erro.append(linha)
                    if "ggml_vulkan: 0 =" in linha and not info["gpu"]:
                        info["gpu"] = linha.split("=", 1)[1].split("|")[0].strip()
                    m = re.search(r"auto-detected language: (\w+)", linha)
                    if m:
                        info["idioma"] = m.group(1)

            t_err = threading.Thread(target=ler_stderr, daemon=True)
            t_err.start()

            for bruto in self.processo.stdout:
                self.checar_cancelado()
                linha = bruto.decode("utf-8", errors="replace").strip()
                m = RE_SEGMENTO.match(linha)
                if m:
                    h1, m1, s1, h2, m2, s2, texto = m.groups()
                    ini = int(h1) * 3600 + int(m1) * 60 + float(s1)
                    fim = int(h2) * 3600 + int(m2) * 60 + float(s2)
                    extra = f"  (GPU: {info['gpu']})" if info["gpu"] else ""
                    self.mostrar_segmento(ini, fim, texto, duracao, com_tempos, extra)

            codigo = self.processo.wait()
            t_err.join(timeout=2)
            self.checar_cancelado()
            if codigo != 0:
                ultimas = "\n".join(log_erro[-15:])
                raise RuntimeError(f"whisper-cli terminou com erro ({codigo}).\n\n{ultimas}")

        self.progresso_set(100)
        partes = [f"Concluído em {time.time() - inicio_t:.0f}s", f"áudio: {fmt(duracao)}"]
        if info["idioma"]:
            partes.append(f"idioma: {info['idioma']}")
        partes.append(f"GPU: {info['gpu']}" if info["gpu"] else "GPU não detectada (rodou na CPU)")
        self.status("  |  ".join(partes))

    def garantir_modelo_ggml(self, nome: str) -> Path:
        destino = PASTA_MODELOS_GGML / f"ggml-{nome}.bin"
        if destino.exists():
            return destino
        PASTA_MODELOS_GGML.mkdir(parents=True, exist_ok=True)
        parcial = destino.with_suffix(".bin.part")
        url = URL_MODELO_GGML.format(nome)
        self.status(f"Baixando modelo '{nome}'...")
        with urllib.request.urlopen(url) as resp, open(parcial, "wb") as f:
            total = int(resp.headers.get("Content-Length") or 0)
            baixado = 0
            while chunk := resp.read(1024 * 1024):
                if self.cancelar_evt.is_set():
                    f.close()
                    parcial.unlink(missing_ok=True)
                    raise Cancelado()
                f.write(chunk)
                baixado += len(chunk)
                if total:
                    self.progresso_set(baixado / total * 100)
                    self.status(f"Baixando modelo '{nome}'... {baixado / 2**20:.0f} de {total / 2**20:.0f} MB")
        parcial.replace(destino)
        self.progresso_set(0)
        return destino

    # ---------- motor CPU: faster-whisper ----------
    def transcrever_cpu(self, arquivo: Path, nome_modelo: str, idioma, com_tempos: bool):
        if nome_modelo not in self.modelos_cpu:
            self.status(f"Carregando modelo '{nome_modelo}' (na 1ª vez ele é baixado, pode demorar)...")
            from faster_whisper import WhisperModel
            self.modelos_cpu[nome_modelo] = WhisperModel(nome_modelo, device="cpu", compute_type="int8")
        modelo = self.modelos_cpu[nome_modelo]

        self.status("Transcrevendo...")
        inicio_t = time.time()
        segmentos, info = modelo.transcribe(str(arquivo), language=idioma, vad_filter=True)
        duracao = info.duration or 1
        for s in segmentos:
            self.checar_cancelado()
            self.mostrar_segmento(s.start, s.end, s.text, duracao, com_tempos, f"  (idioma: {info.language})")

        self.progresso_set(100)
        self.status(f"Concluído em {time.time() - inicio_t:.0f}s  |  idioma: {info.language}  |  áudio: {fmt(duracao)}  |  CPU")


def converter_para_wav(origem: Path, destino: Path, cancelar_evt: threading.Event) -> float:
    """Converte qualquer áudio/vídeo para WAV mono 16 kHz 16-bit. Retorna a duração em segundos."""
    import av

    amostras = 0
    with av.open(str(origem)) as entrada, wave.open(str(destino), "wb") as saida:
        saida.setnchannels(1)
        saida.setsampwidth(2)
        saida.setframerate(16000)
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        def escrever(quadro):
            nonlocal amostras
            for q in resampler.resample(quadro):
                saida.writeframes(q.to_ndarray().tobytes())
                amostras += q.samples

        for quadro in entrada.decode(audio=0):
            if cancelar_evt.is_set():
                return 0.0
            escrever(quadro)
        escrever(None)  # esvazia o resampler
    return amostras / 16000


def fmt(segundos: float) -> str:
    m, s = divmod(int(segundos), 60)
    h, m = divmod(m, 60)
    return f"{h:02d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"


if __name__ == "__main__":
    root = tk.Tk()
    App(root)
    root.mainloop()
