// Lua · el programa que escribe lo que se dice. Es whisper.cpp (MIT) con una puerta muy simple: órdenes de una
// línea por la entrada, separadas por tabuladores, y una respuesta en JSON por línea. Se queda abierto con el modelo cargado, porque
// Lua le pide muchos trozos cortos. El texto va y viene en UTF-8 y las rutas también, así no importan las tildes del usuario.
//   tarjetas                                             -> {"tarjetas":[{"n":0,"nombre":"...","mb":6144,"tipo":"propia"}]}
//   modelo <ruta> <tarjeta, -1 el procesador> <hilos> <cabezas>  -> {"modelo":true,"donde":"..."}
//   audio <ruta de un f32 a 16 kHz>                       -> {"audio":segundos}
//   trozo <desde> <hasta> <idioma> <haz> <pista> [contexto] -> {"piezas":[["texto",p,t0,t1,t_dtw], ...],"silencio":p}
// El texto de cada pieza puede ser media letra. Va byte a byte y Lua lo junta.
#include "whisper.h"
#include "ggml-backend.h"
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <iostream>
#include <map>
#include <string>
#include <thread>
#include <vector>
#ifdef _WIN32
#define NOMINMAX
#include <windows.h>
#include <fcntl.h>
#include <io.h>
static FILE * abrir(const std::string & r) {
    int n = MultiByteToWideChar(CP_UTF8, 0, r.c_str(), -1, nullptr, 0); std::wstring w(n, 0);
    MultiByteToWideChar(CP_UTF8, 0, r.c_str(), -1, &w[0], n); return _wfopen(w.c_str(), L"rb");
}
#else
static FILE * abrir(const std::string & r) { return fopen(r.c_str(), "rb"); }
#endif

static std::string js(const char * s) {                 // cada byte como un carácter
    std::string o = "\""; char b[8];
    for (; *s; ++s) { unsigned char c = (unsigned char) *s; if (c == '"' || c == '\\') { o += '\\'; o += (char) c; } else if (c < 32 || c > 126) { snprintf(b, sizeof b, "\\u%04x", c); o += b; } else o += (char) c; }
    return o + "\"";
}
static void di(const std::string & s) { fwrite(s.data(), 1, s.size(), stdout); fputc('\n', stdout); fflush(stdout); }
static void mal(const std::string & s) { di("{\"error\":" + js(s.c_str()) + "}"); }
static std::string ultimo;
static void callado(enum ggml_log_level nivel, const char * t, void *) { if (nivel == GGML_LOG_LEVEL_ERROR) { ultimo = t; while (!ultimo.empty() && ultimo.back() == '\n') ultimo.pop_back(); } }

static const std::map<std::string, whisper_alignment_heads_preset> CABEZAS = {
    {"base", WHISPER_AHEADS_BASE}, {"small", WHISPER_AHEADS_SMALL}, {"medium", WHISPER_AHEADS_MEDIUM}, {"large-v3", WHISPER_AHEADS_LARGE_V3}, {"large-v3-turbo", WHISPER_AHEADS_LARGE_V3_TURBO}};

int main() {
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY); _setmode(_fileno(stdin), _O_BINARY);
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
#endif
    whisper_log_set(callado, nullptr); ggml_log_set(callado, nullptr);
    ggml_backend_load_all();
    whisper_context * ctx = nullptr; std::vector<float> x; std::string l; int hilos = 4;
    while (std::getline(std::cin, l)) {
        if (!l.empty() && l.back() == '\r') l.pop_back();
        std::vector<std::string> p; size_t a = 0;
        for (;;) { size_t b = l.find('\t', a); p.push_back(l.substr(a, b == std::string::npos ? b : b - a)); if (b == std::string::npos) break; a = b + 1; }
        ultimo.clear();
        if (p[0] == "tarjetas") {
            std::string o; int n = 0;
            for (size_t i = 0; i < ggml_backend_dev_count(); ++i) {
                ggml_backend_dev_t d = ggml_backend_dev_get(i); auto t = ggml_backend_dev_type(d);
                if (t != GGML_BACKEND_DEVICE_TYPE_GPU && t != GGML_BACKEND_DEVICE_TYPE_IGPU) continue;
                size_t libre = 0, total = 0; ggml_backend_dev_memory(d, &libre, &total);
                o += std::string(n ? "," : "") + "{\"n\":" + std::to_string(n) + ",\"nombre\":" + js(ggml_backend_dev_description(d)) + ",\"mb\":" + std::to_string(total >> 20)
                   + ",\"tipo\":\"" + (t == GGML_BACKEND_DEVICE_TYPE_IGPU ? "integrada" : "propia") + "\"}"; ++n;
            }
            di("{\"tarjetas\":[" + o + "]}");
        } else if (p[0] == "modelo" && p.size() >= 5) {
            if (ctx) { whisper_free(ctx); ctx = nullptr; }
            whisper_context_params c = whisper_context_default_params(); int g = atoi(p[2].c_str());
            c.use_gpu = g >= 0; c.gpu_device = g < 0 ? 0 : g; hilos = std::max(1, atoi(p[3].c_str()));
            auto h = CABEZAS.find(p[4]); c.dtw_token_timestamps = h != CABEZAS.end();
            if (c.dtw_token_timestamps) { c.dtw_aheads_preset = h->second; c.flash_attn = false; }        // los tiempos salen de la atención, y la rápida no la enseña
            else c.flash_attn = true;
            ctx = whisper_init_from_file_with_params(p[1].c_str(), c);
            if (ctx) di("{\"modelo\":true}"); else mal("No se pudo abrir el modelo. " + ultimo);
        } else if (p[0] == "audio" && p.size() >= 2) {
            FILE * f = abrir(p[1]); if (!f) { mal("No se pudo abrir el audio"); continue; }
            x.clear(); std::vector<float> t(1 << 20); size_t n; while ((n = fread(t.data(), 4, t.size(), f)) > 0) x.insert(x.end(), t.begin(), t.begin() + n);
            fclose(f); di("{\"audio\":" + std::to_string(x.size() / 16000.0) + "}");
        } else if (p[0] == "trozo" && p.size() >= 6) {
            if (!ctx) { mal("Falta el modelo"); continue; }
            double d0 = atof(p[1].c_str()), d1 = atof(p[2].c_str());
            size_t i0 = std::min(x.size(), (size_t) (std::max(0.0, d0) * 16000)), i1 = std::min(x.size(), (size_t) (std::max(0.0, d1) * 16000));
            if (i1 <= i0) { di("{\"piezas\":[],\"silencio\":1}"); continue; }
            std::vector<float> y(x.begin() + i0, x.begin() + i1); if (y.size() < 17600) y.resize(17600, 0.0f);           // whisper no mira nada de menos de 1 s
            int haz = atoi(p[4].c_str());
            whisper_full_params w = whisper_full_default_params(haz > 1 ? WHISPER_SAMPLING_BEAM_SEARCH : WHISPER_SAMPLING_GREEDY);
            w.n_threads = hilos; w.no_context = true; w.token_timestamps = true; w.print_progress = w.print_realtime = w.print_timestamps = w.print_special = false;
            w.language = p[3].c_str(); w.initial_prompt = p[5].empty() ? nullptr : p[5].c_str(); w.carry_initial_prompt = true; w.suppress_nst = true;          // sin «[música]» ni «♪»
            if (p.size() > 6) w.audio_ctx = atoi(p[6].c_str());          // 1500 son los 30 s. Con menos, un trozo corto tarda menos
            if (haz > 1) w.beam_search.beam_size = haz; else w.greedy.best_of = 1;
            int r = whisper_full(ctx, w, y.data(), (int) y.size());
            if (r) { mal("No se pudo escribir un trozo. " + ultimo); continue; }
            std::string o; float sil = 0; int eot = whisper_token_eot(ctx), ns = whisper_full_n_segments(ctx); bool uno = false; char b[128];
            for (int s = 0; s < ns; ++s) {
                sil = std::max(sil, whisper_full_get_segment_no_speech_prob(ctx, s));
                for (int k = 0; k < whisper_full_n_tokens(ctx, s); ++k) {
                    whisper_token_data t = whisper_full_get_token_data(ctx, s, k); if (t.id >= eot) continue;
                    snprintf(b, sizeof b, ",%.3f,%.2f,%.2f,%.2f]", t.p, i0 / 16000.0 + t.t0 / 100.0, i0 / 16000.0 + t.t1 / 100.0, t.t_dtw < 0 ? -1.0 : i0 / 16000.0 + t.t_dtw / 100.0);
                    o += std::string(uno ? ",[" : "[") + js(whisper_full_get_token_text(ctx, s, k)) + b; uno = true;
                }
            }
            snprintf(b, sizeof b, "],\"silencio\":%.3f}", sil); di("{\"piezas\":[" + o + b);
        } else mal("Orden desconocida");
    }
    if (ctx) whisper_free(ctx);
    return 0;
}
