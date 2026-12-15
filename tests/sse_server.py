"""A minimal OpenAI-compatible SSE server for checking the house's streaming client.

Models:
  s-ok      reasoning in several chunks, then the JSON decision, usage, [DONE]
  s-stall   two reasoning chunks, then only keepalive comments (a stalled provider)
  s-error   one reasoning chunk, then an error chunk inside the stream (as OpenRouter sends)
  s-json    ignores stream and answers plain JSON (a server without streaming)
"""
import json, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DECISION = json.dumps({"think": "streamed", "action": {"do": "wait"}})


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.end_headers()

    def chunk(self, obj):
        self.wfile.write(("data: " + json.dumps(obj) + "\n\n").encode())
        self.wfile.flush()

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n) or b"{}")
        model = body.get("model")
        if model == "s-json" or not body.get("stream"):
            out = json.dumps({"id": "x", "model": model, "choices": [{"index": 0, "finish_reason": "stop",
                              "message": {"role": "assistant", "content": DECISION}}],
                              "usage": {"prompt_tokens": 5, "completion_tokens": 7}, "stream_flag_seen": bool(body.get("stream"))})
            self.send_response(200)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(out.encode())
            return
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(b": OPENROUTER PROCESSING\n\n"); self.wfile.flush()
        base = {"id": "gen-1", "model": model, "provider": "SSE-Test", "object": "chat.completion.chunk"}
        try:
            if model == "s-ok":
                for part in ["I look at the room. ", "Nobody moved. ", "I will wait."]:
                    time.sleep(0.4)
                    self.chunk(dict(base, choices=[{"index": 0, "delta": {"role": "assistant", "content": "", "reasoning": part}}]))
                for part in [DECISION[:15], DECISION[15:]]:
                    time.sleep(0.2)
                    self.chunk(dict(base, choices=[{"index": 0, "delta": {"content": part}}]))
                self.chunk(dict(base, choices=[{"index": 0, "delta": {}, "finish_reason": "stop"}]))
                self.chunk(dict(base, choices=[], usage={"prompt_tokens": 11, "completion_tokens": 30, "cost": 0.00002,
                                                         "completion_tokens_details": {"reasoning_tokens": 12}}))
                self.wfile.write(b"data: [DONE]\n\n"); self.wfile.flush()
            elif model == "s-stall":
                for part in ["Thinking about who knows what. ", "Beatriz looked at the kitchen, so"]:
                    time.sleep(0.3)
                    self.chunk(dict(base, choices=[{"index": 0, "delta": {"content": "", "reasoning": part}}]))
                for _ in range(120):
                    time.sleep(0.5)
                    self.wfile.write(b": OPENROUTER PROCESSING\n\n"); self.wfile.flush()
            elif model == "s-error":
                self.chunk(dict(base, choices=[{"index": 0, "delta": {"content": "", "reasoning": "Starting. "}}]))
                time.sleep(0.3)
                self.chunk(dict(base, error={"code": 502, "message": "Provider disconnected"},
                                choices=[{"index": 0, "delta": {"content": ""}, "finish_reason": "error"}]))
                self.wfile.write(b"data: [DONE]\n\n"); self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
    ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
