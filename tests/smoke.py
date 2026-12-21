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
APP = Path(os.environ.get('RESEARCHMATE_TEST_APP') or ROOT / 'dist/ResearchMate/ResearchMate.exe')


async def exercise(home, http, reopen=False, offline=False, expected_source=None):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    env=dict(os.environ, RESEARCHMATE_HOME=str(home),
             WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=f'--remote-debugging-port={port}')
    env.pop('RESEARCHMATE_PYTHON',None)
    if offline:
        home.mkdir(exist_ok=True)
        env["RESEARCHMATE_PYTHON"] = str(home / "missing-python.exe")
    env.pop('DEEPSEEK_API_KEY',None)
    env.pop('OPENAI_API_KEY',None)
    env.pop('DEEPSEEK_MODEL',None)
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
            for _ in range(150):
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
            await wait("services.completed && el('setup').hidden")
            await js("click('moreTools');click('setupOpen')")
            await wait("!el('setup').hidden && !el('apiPage').hidden")
            await snap('dark-settings')
            await js("click('releaseTab')")
            assert await js("el('repository').value") == expected_source
            assert await js("el('openIssues').hidden") == (not expected_source)
            assert await js("!el('autoCheck').checked")
            await js("click('setupSkip')")
            print('PASS restart, saved setup, native theme, companion and tasks')
            return
        await wait("!el('setup').hidden && el('envRows').children.length===5")
        await wait("!el('rescan').disabled")
        if offline:
            assert await js("el('envRows').children[1].dataset.state==='help' && !!el('envRows').children[1].querySelector('button')")
            await js("click('setupSkip')")
            await wait("el('setup').hidden && services.completed")
            await js("click('todoButton');el('todoTitle').value='Offline';click('todoSave')")
            await wait("el('todoItems').innerText.includes('Offline')")
            print('PASS missing Python, skip setup and offline tasks')
            return
        await snap('welcome')
        assert await js("el('envRows').children[1].dataset.state==='ok' && el('envRows').innerText.includes('随应用提供') && el('envRows').innerText.includes('内置')")
        await js("click('releaseTab')")
        expected_repo=(APP.parent/'repository.txt').read_text().strip()
        assert await js("el('repository').value") == expected_repo
        assert await js("el('openIssues').hidden") == (not expected_repo)
        assert await js("el('setupVersion').textContent === services.version.split('.').slice(0,2).join('.')")
        await snap('updates')
        assert await js("!el('autoCheck').checked")
        if os.getenv("RESEARCHMATE_TEST_LIVE_UPDATE")=="1":
            assert expected_repo=="beautyladoy/ResearchMate"
            await js("click('checkNow')")
            await wait("!el('checkNow').disabled && el('releaseStatus').innerText.length>0")
            result=await js("el('releaseStatus').innerText")
            assert "已是最新版本" in result or "发现新版本" in result, result
            print("PASS live GitHub update check",result)
        await js("""window.setRepo=v=>{el('repository').value=v;el('repository').dispatchEvent(new Event('input'))};
          setRepo('example/../../bad');click('setupSave')""")
        await wait("!el('setupError').hidden && el('checkNow').disabled && el('openIssues').hidden")
        await js("""setRepo('example/researchmate');click('autoCheck');
          chrome.webview.dispatchEvent(new MessageEvent('message',{data:{type:'releaseResult',repository:'example/researchmate',latest:'0.5.0',available:true}}))""")
        assert await js("!el('openRelease').hidden && el('releaseStatus').innerText.includes('0.5.0')")
        await js("setRepo('');click('envTab')")
        assert await js("!el('autoCheck').checked && el('autoCheck').disabled")
        await js("""window.changeLanguage=value=>{el('setupLanguage').value=value;el('setupLanguage').dispatchEvent(new Event('change'))};
          changeLanguage('en');click('setupSave');document.querySelector('[data-provider=openai]').click();click('testService')""")
        await wait("el('probeStatus').innerText.includes('API key')")
        await js("el('apiModel').dispatchEvent(new Event('input'));el('apiSecret').dispatchEvent(new Event('input'))")
        await snap('models')
        await js("""el('apiSecret').value='test-key-for-local-smoke';
          el('apiSecret').dispatchEvent(new Event('input'));click('setupSave')""")
        await wait("el('setup').hidden && services.provider==='openai' && root.lang==='en'")
        assert 'test-key-for-local-smoke' not in (home/'services.json').read_text('utf8')
        assert await js("el('chatButton').innerText==='Ask' && el('chatJump').hidden && el('threadScope').options.length===1")
        await js("click('ideaButton')")
        await snap('english-ideas')
        assert await js("el('ideaStage').value==='初步想法' && el('ideaStage').selectedOptions[0].text==='Draft'")
        await js("click('ideaClose');click('todoButton')")
        await snap('english-tasks')
        await js("click('todoClose');click('commandOpen')")
        await snap('english-commands')
        assert await js("el('commandHint').textContent.includes('Complete')")
        await js("click('commandClose');click('chatButton');click('chatHistory')")
        await wait("el('threadStatus').textContent==='No chats yet.'")
        await snap('english')
        direct=home/'chats-openai'
        direct.mkdir(exist_ok=True)
        thread='00000000-0000-4000-8000-000000000001'
        (direct/(thread+'.jsonl')).write_text('\n'.join(json.dumps(row) for row in [
            dict(id=thread, title='Resume fixture', archived=False, project=None),
            dict(role='paper', text='Paper', notes='not shown'),
            dict(role='assistant', text='Fixture answer')
        ])+'\n', encoding='utf-8')
        await js("el('threadSearch').dispatchEvent(new Event('input'))")
        await wait("el('threadRows').firstChild")
        await js("el('threadRows').firstChild.click()")
        await wait("el('chatLog').innerText.includes('Fixture answer')")
        assert await js("!el('chatLog').innerText.includes('not shown')")
        await js("click('chatEnd');click('moreTools');click('setupOpen')")
        await wait("!el('setup').hidden && !el('removeSecret').hidden")
        await js("""click('removeSecret');changeLanguage('zh');document.querySelector('[data-provider=codex]').click();click('setupSave')""")
        await wait("el('setup').hidden && services.provider==='codex' && root.lang==='zh-CN'")
        assert not json.loads((home/'services.json').read_text('utf8'))['openaiProtected']
        print('PASS environment, language, offline key test, protected key write/remove, provider switching')
        await snap('toolbar')
        await js("click('moreTools')")
        await snap('tools')
        assert await js("el('translate').offsetTop===el('exitApp').offsetTop")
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
            await exercise(home,http,True,expected_source="")
            prefs=home/"services.json"
            previous=json.loads(prefs.read_text(encoding="utf-8-sig"))
            previous.pop("settingsVersion")
            packaged=(APP.parent/"repository.txt").read_text().strip()
            for source in ("", "another/project"):
                previous["repository"]=source
                prefs.write_text(json.dumps(previous),encoding="utf-8")
                await exercise(home,http,True,expected_source=source or packaged)
            print("PASS 0.3 migration, custom repository and explicit opt-out")
            await exercise(home/"offline",http,offline=True)

if __name__=='__main__':
    asyncio.run(main())
