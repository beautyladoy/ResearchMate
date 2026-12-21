"""Offline desktop integration test. Needs a local Windows desktop and aiohttp."""
import asyncio
import base64
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile

import aiohttp

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'dist/ResearchMate/ResearchMate.exe'


async def exercise(home, http, reopen=False):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    env=dict(os.environ, RESEARCHMATE_HOME=str(home), RESEARCHMATE_PYTHON=sys.executable,
             WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-port={port}')
    env.pop('DEEPSEEK_API_KEY',None)
    proc=subprocess.Popen([str(APP)],env=env,cwd=home)
    ws=None
    errors=[]
    try:
        for _ in range(120):
            await asyncio.sleep(.1)
            try:
                async with http.get(f'http://127.0.0.1:{port}/json/list') as response:
                    url=next((t['webSocketDebuggerUrl'] for t in await response.json()
                              if t['url'].startswith('https://researchmate.invalid/index.html')),None)
                if url:
                    ws=await http.ws_connect(url)
                    break
            except (aiohttp.ClientError,OSError):
                pass
        assert ws is not None,('No desktop',proc.poll())
        index=0

        async def call(method,**params):
            nonlocal index
            index+=1
            await ws.send_json(dict(id=index,method=method,params=params))
            while True:
                msg=await ws.receive_json(timeout=8)
                if msg.get('method')=='Runtime.exceptionThrown':
                    detail=msg['params']['exceptionDetails']
                    errors.append(detail.get('exception',{}).get('description',detail['text']))
                if msg.get('id')==index:
                    return msg['result']

        async def js(expression):
            r=await call('Runtime.evaluate',expression=expression,returnByValue=True)
            if 'exceptionDetails' in r:
                raise AssertionError((expression,r['exceptionDetails']))
            return r['result'].get('value')

        async def wait(expr):
            for _ in range(80):
                if await js('!!('+expr+')'):
                    return
                await asyncio.sleep(.1)
            raise AssertionError(expr)

        async def snap(name):
            await asyncio.sleep(.45)
            data=await call('Page.captureScreenshot',format='png')
            (ROOT/'dist'/f'{name}.png').write_bytes(base64.b64decode(data['data']))
            assert await js("document.body.scrollWidth<=innerWidth+2 && document.body.offsetHeight<=innerHeight+2"),name

        await call('Runtime.enable')
        await wait("window.commandBar && window.companion && typeof researchIdeas==='object' && el('chatButton').onclick")
        await js("window.click=id=>el(id).click();window.root=document.documentElement")
        if reopen:
            await wait("root.dataset.scheme==='dark' && root.dataset.avatar==='peach' && el('todoCount').innerText.includes('2')")
            print('PASS restart, native theme, companion and tasks')
            return
        await snap('toolbar')
        await js("click('moreTools')")
        await snap('tools')
        await js("click('personalOpen');document.querySelector('input[value=peach]').click();click('personalOpen');click('readerTheme');click('moreTools')")
        await js("click('commandOpen')")
        await call('Input.insertText',text='\\i')
        await snap('palette')
        await call('Input.dispatchKeyEvent',type='rawKeyDown',key='Tab',code='Tab',windowsVirtualKeyCode=9)
        assert await js("el('commandInput').value.startsWith('\\\\idea ')")
        await call('Input.insertText',text='固定随机种子，再比较两个模型的结果。')
        await call('Input.dispatchKeyEvent',type='rawKeyDown',key='Enter',code='Enter',windowsVirtualKeyCode=13)
        await wait("companion.feedback==='已存灵感'")
        await js("click('ideaBrowse')")
        await wait("el('ideaRows').innerText.includes('随机种子')")
        await snap('ideas')
        await js("click('ideaDaily')")
        await wait("el('ideaRatings').firstChild")
        await js("el('ideaRatings').firstChild.click()")
        await wait("companion.feedback==='今日回顾完成'")
        await js("click('ideaClose');click('todoButton');el('todoTitle').value='复现实验';el('todoTitle').dispatchEvent(new Event('input'));click('todoSave')")
        await wait("companion.feedback==='已记下待办'")
        await snap('tasks')
        await js("click('todoClose');click('commandOpen')")
        await call('Input.insertText',text='明天下午三点开组会')
        await wait("el('commandRows').innerText.includes('待办')")
        await call('Input.dispatchKeyEvent',type='rawKeyDown',key='Enter',code='Enter',windowsVirtualKeyCode=13)
        await wait("el('todoCount').textContent.includes('2')")
        await js("click('todoClose');click('chatButton')")
        await wait("el('paperMode').value==='off'")
        await snap('chat')
        assert (home/'paper-library').exists()
        await js("""const post=chrome.webview.postMessage.bind(chrome.webview);
          chrome.webview.postMessage=m=>{if(m.type==='chatSend')window.ck=m.chatKey;else post(m)};
          window.emit=data=>chrome.webview.dispatchEvent(new MessageEvent('message',{data}));
          el('chatQuestion').value='怎么设计对照实验？';el('chatQuestion').dispatchEvent(new Event('input'));click('chatSubmit');
          emit({type:'chatDelta',chatKey:ck,text:'**固定其余条件**，仅改变一个变量。可比较 $x^2+y^2$。'});
          emit({type:'chatDone',chatKey:ck})""")
        await wait("el('chatAnswer').querySelector('math') && el('chatAnswer').querySelector('strong')")
        await snap('answer')
        await js("click('chatEnd');setFold(true)")
        await wait("document.body.dataset.fold==='ball'")
        await snap('compact')
        await js("setFold(false)")
        await wait("document.body.dataset.fold==='full'")
        assert not errors,errors
        print('PASS shortcuts, saved idea, review, task, PDF service, simulated Codex rendering, fold')
    finally:
        if errors:
            print(errors[:3])
        if ws:
            try:
                await js("send({type:'exit'})")
            except Exception:
                pass
            await ws.close()
        try:
            proc.wait(4)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(4)


async def main():
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        home=Path(tmp)
        async with aiohttp.ClientSession() as http:
            await exercise(home,http)
            with sqlite3.connect(home/'research-ideas.sqlite3') as db:
                assert db.execute('select count(*) from notes').fetchone()[0]==1
            await exercise(home,http,True)

if __name__=='__main__':
    asyncio.run(main())
