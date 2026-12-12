import { MAX_CSV_BYTES } from "../packages/core/src/csv.js";
import {
  logInternalError,
  safeClientMessage,
} from "../packages/core/src/errors.js";
import {
  cleanRssKey,
  encryptCredential,
  escapeHtml,
  getDatabase,
  guardAbuse,
  htmlPage,
  jsonForScript,
  LibraryRepository,
  oauthQuery,
  openAuth,
  parseGoodreadsCsv,
  parseGoodreadsIdentity,
  publicBaseUrl,
  widgetSnippets,
} from "../packages/server-vercel/src/index.js";

export async function GET(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;
  const ready = openAuth();
  if (!ready.ok) return ready.response;
  try {
    const session = await ready.auth.api.getSession({
      headers: request.headers,
    });
    if (!session) return new Response("Unauthorized", { status: 401 });
    return connectPage(oauthQuery(request));
  } catch (error) {
    const failure = connectFailure(error);
    return connectPage("", failure.message, failure.status);
  }
}

const RSS_KEY_REQUIRED =
  "Add your RSS key or upload your library CSV. Goodreads only shares shelves with the key.";

export async function POST(request: Request): Promise<Response> {
  const limited = await guardAbuse(request);
  if (limited) return limited;
  const ready = openAuth();
  if (!ready.ok) return ready.response;
  try {
    const session = await ready.auth.api.getSession({
      headers: request.headers,
    });
    if (!session)
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    const form = await request.formData();
    const identity = parseGoodreadsIdentity(String(form.get("profile") ?? ""));
    const rssKey = cleanRssKey(String(form.get("rss_key") ?? ""));
    const csv = form.get("library");
    const hasCsv = csv instanceof File && csv.size > 0;
    // Goodreads returns 404 for shelf RSS without the owner's key, so a
    // profile alone gives the tools and the widget nothing to read.
    if (!rssKey && !hasCsv) throw new Error(RSS_KEY_REQUIRED);
    const repository = new LibraryRepository(getDatabase());
    await repository.saveProfile(
      session.user.id,
      identity.userId,
      identity.profileUrl,
      rssKey ? encryptCredential(rssKey) : undefined,
    );
    if (hasCsv) {
      if (csv.size > MAX_CSV_BYTES)
        throw new Error("CSV exports must be no larger than 10 MB.");
      await repository.importBooks(
        session.user.id,
        parseGoodreadsCsv(await csv.text()),
      );
    }

    let widgetId: string | undefined;
    let snippets;
    if (form.get("widget") !== null) {
      const showReviews = form.get("reviews") !== null;
      const existing = await repository.widgetsForUser(session.user.id);
      const created = existing[0]
        ? await repository.updateWidget(session.user.id, existing[0].widgetId, {
            enabled: true,
            showReviews,
          })
        : await repository.createWidget(session.user.id, {
            enabled: true,
            showReviews,
          });
      widgetId = created?.widgetId;
      if (widgetId) {
        snippets = widgetSnippets({
          baseUrl: publicBaseUrl(),
          widgetId,
          shelf: "currently-reading",
          layout: "shelf",
          theme: "editorial",
          limit: 6,
          showStats: true,
        });
      }
    }

    return Response.json({
      connected: true,
      ...(widgetId ? { widgetId } : {}),
      ...(snippets ? { snippets } : {}),
    });
  } catch (error) {
    const failure = connectFailure(error);
    return Response.json(
      { error: failure.message },
      { status: failure.status },
    );
  }
}

function connectFailure(error: unknown): { message: string; status: number } {
  const safe = safeClientMessage(error);
  if (safe) return { message: safe, status: 400 };
  logInternalError(error);
  return { message: "Could not connect Goodreads.", status: 500 };
}

function connectPage(query: string, error?: string, status = 200): Response {
  return htmlPage(
    "Connect Goodreads",
    `<h1>Connect your Goodreads library</h1>
    <p>Add your profile and your shelf RSS key. Your password and cookies stay
    with Goodreads.${error ? `<br><span class="error">${escapeHtml(error)}</span>` : ""}</p>

    <form id="connect" class="card" enctype="multipart/form-data">
      <label>Profile URL or user ID
        <input name="profile" required placeholder="https://www.goodreads.com/user/show/12345">
      </label>
      <label>RSS key
        <input name="rss_key" autocomplete="off">
      </label>
      <p class="note">Goodreads only shares your shelves with this key. Open My Books →
      a shelf → RSS, and copy the part after <code>key=</code> in the address. It is
      encrypted before storage.</p>
      <label>Library CSV (instead of the key, or for your full history)
        <input name="library" type="file" accept=".csv,text/csv">
      </label>

      <label class="check"><input type="checkbox" name="widget">
        Enable a public bookshelf widget</label>
      <label class="check"><input type="checkbox" name="reviews">
        Show my reviews on the widget (optional)</label>
      <p class="note">The widget shares only the shelves you allow later. Your RSS
      key is never part of a widget.</p>

      <button type="submit">Connect Goodreads</button>
      <p id="message" aria-live="polite"></p>
    </form>

    <section id="done" class="card" hidden>
      <p class="ok">Saved. Your library is connected.</p>
      <h2>Your widget</h2>
      <p class="note">Your widget id is <code id="done-id"></code>.
      <a id="done-studio" href="/#studio">Preview it on your own shelf</a>, or paste
      this where the shelf should appear.</p>
      <pre id="done-snippet"></pre>
      <div class="snippet-actions">
        <button type="button" class="secondary" id="done-copy">Copy snippet</button>
      </div>
      <p class="note">Manage shelves, rotate, or disable it at any time on the
      <a href="/widget">widget page</a>.</p>
      <button type="button" id="done-continue">Finish connecting your AI client</button>
    </section>`,
    query
      ? `const q=${jsonForScript(query)};
    const form=document.querySelector('#connect');
    const button=form.querySelector('button');
    const message=document.querySelector('#message');
    const done=document.querySelector('#done');
    const snippet=document.querySelector('#done-snippet');

    async function continueAuth(){
      button.disabled=true;message.className='';message.textContent='Finishing…';
      try{
        const response=await fetch('/api/auth/oauth2/continue',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({postLogin:true,oauth_query:q})});
        const result=await response.json();
        if(!response.ok||!result.url)throw new Error(result.message||'Could not continue authorization.');
        location.assign(result.url);
      }catch(error){message.className='error';message.textContent=error.message;button.disabled=false}
    }

    form.addEventListener('submit',async(event)=>{
      event.preventDefault();
      const data=new FormData(form);const file=data.get('library');
      if(!String(data.get('rss_key')||'').trim()&&!(file&&file.size)){message.className='error';message.textContent='Add your RSS key or upload your library CSV. Goodreads only shares shelves with the key.';return}
      button.disabled=true;message.className='';message.textContent='Saving…';
      try{
        const response=await fetch('/connect',{method:'POST',body:data});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||'Could not save your library.');
        if(result.widgetId&&result.snippets){
          form.hidden=true;done.hidden=false;snippet.textContent=result.snippets.html;
          document.querySelector('#done-id').textContent=result.widgetId;
          document.querySelector('#done-studio').href=result.snippets.studioUrl;
          message.textContent='';
        } else {
          await continueAuth();
        }
      }catch(error){message.className='error';message.textContent=error.message;button.disabled=false}
    });

    document.querySelector('#done-copy').addEventListener('click',async()=>{
      const copy=document.querySelector('#done-copy');
      await navigator.clipboard.writeText(snippet.textContent);
      copy.textContent='Copied';
      setTimeout(()=>{copy.textContent='Copy snippet'},1400);
    });
    document.querySelector('#done-continue').addEventListener('click',continueAuth);`
      : "",
    status,
  );
}
