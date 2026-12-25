"""Run code in the open Blender window through its MCP add-on: python blender/live.py file.py  (or -c "code")"""
import socket, json, sys
def call(code, timeout=60):
    s = socket.create_connection(('127.0.0.1', 9876), 5); s.settimeout(timeout); s.sendall(json.dumps({'type': 'execute', 'code': code, 'strict_json': False}).encode() + b'\0'); b = b''
    while b'\0' not in b:
        d = s.recv(65536)
        if not d: break
        b += d
    return b.rstrip(b'\0').decode()
if __name__ == '__main__': print(call(sys.argv[2] if sys.argv[1] == '-c' else open(sys.argv[1]).read())[:4000])
