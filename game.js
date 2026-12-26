(() => {
  "use strict";
  const cfg = window.BRAINROT_CONFIG || {};
  const $ = id => document.getElementById(id);
  const screens = ["home","lobby","game","daily","daily-results","solo","solo-results","results"];
  let sb, userId, profile, room, players=[], channel, currentQuestion=-1, timerHandle, hostAdvanceHandle, roomPollHandle, advanceInProgress=false, seconds=15, answered=false, skipped=false, toastHandle;
  let dailyQuestions=[],dailyIndex=0,dailyScore=0,dailyCorrect=0,dailyDone=false;
  let soloSessionId=null,soloQuestions=[],soloIndex=0,soloScore=0,soloCorrect=0,soloAnswered=false;
  let presenceTimer=null;
  const learning={
    game:{id:null,mode:'multiplayer',context:{},hints:[],level:0},
    daily:{id:null,mode:'daily',context:{},hints:[],level:0},
    solo:{id:null,mode:'solo',context:{},hints:[],level:0}
  };
  const isConfigured = () => cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT") && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");
  function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(toastHandle);toastHandle=setTimeout(()=>el.classList.remove("show"),2800)}
  function show(name){screens.forEach(s=>$("screen-"+s).classList.toggle("hidden",s!==name))}
  function requireConfig(){if(!isConfigured()){toast("Add your Supabase URL and anon key in config.js first.");return false}return true}
  async function init(){
    $("show-create").onclick=()=>{ $("create-panel").classList.remove("hidden");$("join-panel").classList.add("hidden");$("nickname").focus() };
    $("show-join").onclick=()=>{ $("join-panel").classList.remove("hidden");$("create-panel").classList.add("hidden");$("nickname").focus() };
    $("create-room").onclick=createRoom; $("join-room").onclick=joinRoom;
    $("copy-invite").onclick=copyInvite; $("start-game").onclick=startGame;
    $("leave-room").onclick=leaveOrCloseRoom; $("rematch").onclick=rematch;
    $("share-result").onclick=shareResult; $("back-home").onclick=leaveRoom;
    $("rate-game").onclick=async()=>{await leaveRoom();$("community-reviews").scrollIntoView({behavior:"smooth",block:"start"})};
    $("game-hint-button").onclick=()=>revealHint("game");$("daily-hint-button").onclick=()=>revealHint("daily");$("solo-hint-button").onclick=()=>revealHint("solo");
    $("start-daily").onclick=startDailyChallenge;$("daily-next").onclick=nextDailyQuestion;
    $("start-solo").onclick=startSoloPractice;$("solo-next").onclick=nextSoloQuestion;$("solo-exit").onclick=exitSoloPractice;$("solo-play-again").onclick=startSoloPractice;$("solo-home").onclick=()=>{show("home");loadProgress()};$("daily-exit").onclick=()=>{show("home")};$("daily-back-home").onclick=()=>{show("home")};
    $("review-form").addEventListener("submit",submitReview);
    document.querySelectorAll("#rating-stars button").forEach(button=>button.addEventListener("click",()=>setReviewRating(Number(button.dataset.rating))));
    $("room-code-input").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6));
    if(!requireConfig()) return;
    if(!window.supabase?.createClient){toast("Could not load Supabase SDK. Check your internet connection.");return}
    sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
    // Reuse the existing anonymous session; do not create a new user on every refresh.
    let {data:{session},error}=await sb.auth.getSession();
    if(error){toast("Could not restore session: "+error.message);return}
    if(!session){const signed=await sb.auth.signInAnonymously();if(signed.error){toast("Supabase sign-in failed: "+signed.error.message);return}session=signed.data.session}
    userId=session.user.id;
    await sendPresenceHeartbeat();
    presenceTimer=setInterval(sendPresenceHeartbeat,120000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)sendPresenceHeartbeat()});
    await loadReviews();
    await loadProgress();await loadDailyLeaderboard();
    const params=new URLSearchParams(location.search);
    const invite=params.get("room");
    if(invite){$("room-code-input").value=invite.toUpperCase();$("join-panel").classList.remove("hidden")}
    await restoreRoom();
  }
  let selectedReviewRating=0;
  function setReviewRating(value){
    selectedReviewRating=value;
    document.querySelectorAll("#rating-stars button").forEach(button=>{
      const active=Number(button.dataset.rating)<=value;
      button.classList.toggle("selected",active);
      button.setAttribute("aria-pressed",active&&Number(button.dataset.rating)===value?"true":"false");
    });
  }
  function stars(value){return "★".repeat(value)+"☆".repeat(5-value)}
  async function loadReviews(){
    const list=$("reviews-list");
    try{
      const [{data:ratings,error:ratingError},{data:reviews,error:reviewError},{data:mine,error:mineError}]=await Promise.all([
        sb.from("bb_reviews").select("rating"),
        sb.from("bb_reviews").select("nickname,rating,comment,created_at,updated_at").order("updated_at",{ascending:false}).limit(8),
        sb.from("bb_reviews").select("nickname,rating,comment").eq("user_id",userId).maybeSingle()
      ]);
      if(ratingError)throw ratingError;if(reviewError)throw reviewError;if(mineError)throw mineError;
      const count=(ratings||[]).length;
      const average=count?(ratings.reduce((sum,item)=>sum+item.rating,0)/count):0;
      $("review-average").textContent=count?average.toFixed(1):"—";
      $("review-average-stars").textContent=count?stars(Math.round(average)):"☆☆☆☆☆";
      $("review-count").textContent=count===1?"1 review":`${count} reviews`;
      if(mine){$("review-name").value=mine.nickname;$("review-comment").value=mine.comment||"";setReviewRating(mine.rating)}
      list.innerHTML="";
      if(!reviews?.length){list.innerHTML='<p class="reviews-empty">No reviews yet. Be the first to rate Brainrot Battle!</p>';return}
      reviews.forEach(review=>{
        const card=document.createElement("article");card.className="review-card";
        const top=document.createElement("div");top.className="review-card-top";
        const name=document.createElement("span");name.className="review-card-name";name.textContent=review.nickname;
        const rating=document.createElement("span");rating.className="review-card-stars";rating.textContent=stars(review.rating);
        top.append(name,rating);card.appendChild(top);
        const date=document.createElement("div");date.className="review-card-date";
        const stamp=review.updated_at||review.created_at;date.textContent=stamp?new Date(stamp).toLocaleDateString():"";card.appendChild(date);
        if(review.comment){const comment=document.createElement("p");comment.className="review-card-comment";comment.textContent=review.comment;card.appendChild(comment)}
        list.appendChild(card);
      });
    }catch(error){
      console.error("Could not load reviews:",error);
      list.innerHTML='<p class="reviews-empty">Community reviews are temporarily unavailable.</p>';
    }
  }
  async function submitReview(event){
    event.preventDefault();
    if(!sb||!userId){toast("Please wait for the game to connect.");return}
    const nickname=$("review-name").value.trim().replace(/\s+/g," ");
    const comment=$("review-comment").value.trim();
    if(nickname.length<2||nickname.length>18){toast("Nickname must be 2–18 characters.");return}
    if(!selectedReviewRating){toast("Please choose a star rating first.");return}
    $("submit-review").disabled=true;
    try{
      const {error}=await sb.from("bb_reviews").upsert({user_id:userId,nickname,rating:selectedReviewRating,comment,updated_at:new Date().toISOString()},{onConflict:"user_id"});
      if(error)throw error;
      toast("Thanks! Your review is live.");
      await loadReviews();
    }catch(error){console.error(error);toast("Could not save review: "+error.message)}
    finally{$("submit-review").disabled=false}
  }

  async function sendPresenceHeartbeat(){
    if(!sb||!userId)return;
    const nickname=(profile?.nickname||$("nickname")?.value||"Player").trim().slice(0,18)||"Player";
    const {error}=await sb.rpc("bb_presence_heartbeat",{p_nickname:nickname,p_room_id:room?.id||null});
    if(error)console.warn("Presence heartbeat:",error.message);
  }

  const ACTIVE_ROOM_KEY="brainrot_active_room";
  async function findActiveMembership(){
    const {data,error}=await sb.from("bb_players").select("room_id,nickname,generation,score").eq("user_id",userId);
    if(error)throw error;
    for(const member of (data||[]).slice().reverse()){
      const {data:r,error:re}=await sb.from("bb_rooms").select("*").eq("id",member.room_id).maybeSingle();
      if(re)throw re;
      if(r&&(r.status==="waiting"||r.status==="playing"))return {member,room:r};
    }
    return null;
  }
  async function restoreRoom(){
    try{
      // The saved key is a hint only; query Supabase as well so the room can
      // still be recovered if browser storage was cleared.
      let membership=await findActiveMembership();
      if(membership){
        room=membership.room;profile={nickname:membership.member.nickname,generation:membership.member.generation};
      }else{
        localStorage.removeItem(ACTIVE_ROOM_KEY);
        // Recover a host-created room even if their player row was not saved.
        const {data:hostRoom,error}=await sb.from("bb_rooms").select("*").eq("host_id",userId).in("status",["waiting","playing"]).order("created_at",{ascending:false}).limit(1).maybeSingle();
        if(error)throw error;
        if(!hostRoom)return;
        room=hostRoom;
        const {data:ownPlayer}=await sb.from("bb_players").select("nickname,generation").eq("room_id",room.id).eq("user_id",userId).maybeSingle();
        profile=ownPlayer?{nickname:ownPlayer.nickname,generation:ownPlayer.generation}:{nickname:"Host",generation:"spectator"};
      }
      localStorage.setItem(ACTIVE_ROOM_KEY,room.id);
      if(room.status==="playing")currentQuestion=room.current_question;
      await enterLobby();
      await sendPresenceHeartbeat();
      toast("Reconnected to your room.");
    }catch(e){console.error(e);toast("Could not restore your room: "+e.message)}
  }
  async function preventMultipleRooms(){
    const active=await findActiveMembership();
    if(active){
      room=active.room;profile={nickname:active.member.nickname,generation:active.member.generation};
      localStorage.setItem(ACTIVE_ROOM_KEY,room.id);
      await enterLobby();
      toast("You're already in an active room. Reconnected instead.");
      return true;
    }
    return false;
  }
  function resetLearning(prefix,questionId,mode,context={}){
    const state=learning[prefix];state.id=questionId;state.mode=mode;state.context=context;state.hints=[];state.level=0;
    $(prefix+"-hint-text").textContent="";$(prefix+"-hint-button").disabled=!questionId;
    $(prefix+"-hint-button").textContent="💡 Reveal hint 1 / 3";
    $(prefix+"-explanation").classList.add("hidden");
    $(prefix+"-explanation-text").textContent="";$(prefix+"-option-explanations").innerHTML="";
  }
  async function requestLearning(prefix,action){
    const state=learning[prefix];
    if(!state.id){toast("Learning content is not available for this question.");return null}
    const args={
      p_mode:state.mode,
      p_question_id:state.id,
      p_room_id:state.context.room_id||null,
      p_question_index:state.context.question_index,
      p_session_id:state.context.session_id||null
    };
    const rpcName=action==="hint"?"bb_get_learning_hints":"bb_get_learning_explanation";
    const {data,error}=await sb.rpc(rpcName,args);
    if(error){console.warn("Learning content:",error);toast(error.message||"Learning content is temporarily unavailable.");return null}
    return data;
  }
  async function revealHint(prefix){
    const state=learning[prefix];if(!state.id||state.level>=3)return;
    const button=$(prefix+"-hint-button");button.disabled=true;
    const data=await requestLearning(prefix,"hint");
    if(data?.hints?.length===3){state.hints=data.hints;const hint=state.hints[state.level];state.level++;
      $(prefix+"-hint-text").textContent=`Hint ${state.level}: ${hint}`;
      button.textContent=state.level>=3?"All hints revealed":"💡 Reveal hint "+(state.level+1)+" / 3";
      button.disabled=state.level>=3;
    }else button.disabled=false;
  }
  async function showLearning(prefix){
    const hintButton=$(prefix+"-hint-button");
    if(hintButton){hintButton.disabled=true;hintButton.textContent="Hints closed";}
    const data=await requestLearning(prefix,"learn");if(!data)return;
    $(prefix+"-explanation-text").textContent=(data.explanation||"")+(data.correct_answer?" Correct answer: "+data.correct_answer+".":"");
    const list=$(prefix+"-option-explanations");list.innerHTML="";
    (data.option_explanations||[]).forEach((item,index)=>{const li=document.createElement("li");li.textContent=String.fromCharCode(65+index)+". "+item;list.appendChild(li)});
    $(prefix+"-explanation").classList.remove("hidden");
  }
  function readProfile(){
    const nickname=$("nickname").value.trim().replace(/\s+/g," ");
    if(nickname.length<2){toast("Choose a nickname with at least 2 characters.");return null}
    return {nickname,generation:$("generation").value};
  }
  function makeCode(){return Math.random().toString(36).slice(2,8).toUpperCase().padEnd(6,"X")}
  async function createRoom(){
    if(!requireConfig()||!sb)return;
    profile=readProfile();if(!profile)return;
    try{if(await preventMultipleRooms())return}catch(e){toast(e.message);return}
    $("create-room").disabled=true;
    try{
      let created=null;
      for(let i=0;i<5&&!created;i++){
        const code=makeCode();
        const {data,error}=await sb.from("bb_rooms").insert({code,host_id:userId,status:"waiting",current_question:-1}).select().single();
        if(!error)created=data;
        else if(error.code!=="23505")throw error;
      }
      if(!created)throw new Error("Could not generate a unique room code. Try again.");
      room=created;
      await addPlayer();
      localStorage.setItem(ACTIVE_ROOM_KEY,room.id);
      await enterLobby();
      await sendPresenceHeartbeat();
    }catch(e){toast(e.message)}finally{$("create-room").disabled=false}
  }
  async function joinRoom(){
    if(!requireConfig()||!sb)return;
    profile=readProfile();if(!profile)return;
    try{if(await preventMultipleRooms())return}catch(e){toast(e.message);return}
    const code=$("room-code-input").value.trim().toUpperCase();
    if(code.length!==6){toast("Enter the 6-character room code.");return}
    $("join-room").disabled=true;
    try{
      const {data,error}=await sb.from("bb_rooms").select("*").eq("code",code).maybeSingle();
      if(error)throw error;if(!data)throw new Error("Room not found. Check the code.");
      if(data.status!=="waiting")throw new Error("This battle has already started.");
      room=data;
      const {count}=await sb.from("bb_players").select("*",{count:"exact",head:true}).eq("room_id",room.id);
      if(count>=12)throw new Error("This room is full (12 players max).");
      await addPlayer();localStorage.setItem(ACTIVE_ROOM_KEY,room.id);await enterLobby();
      await sendPresenceHeartbeat();
    }catch(e){toast(e.message)}finally{$("join-room").disabled=false}
  }
  async function addPlayer(){
    const {error}=await sb.from("bb_players").upsert({room_id:room.id,user_id:userId,nickname:profile.nickname,generation:profile.generation,score:0,joined_at:new Date().toISOString()},{onConflict:"room_id,user_id"});
    if(error)throw error;
  }
  async function enterLobby(){
    show("lobby");$("room-code").textContent=room.code;
    const roomUrl=new URL(location.href);roomUrl.searchParams.set("room",room.code);history.replaceState({},"",roomUrl.toString());
    if(channel)await sb.removeChannel(channel);
    channel=sb.channel("room-"+room.id)
      .on("postgres_changes",{event:"*",schema:"public",table:"bb_players",filter:"room_id=eq."+room.id},async()=>{await refreshPlayers();if(!$("screen-game").classList.contains("hidden"))await updateGameScores()})
      .on("postgres_changes",{event:"INSERT",schema:"public",table:"bb_answers",filter:"room_id=eq."+room.id},async()=>{if(!$("screen-game").classList.contains("hidden"))await updateGameScores()})
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"bb_rooms",filter:"id=eq."+room.id},async payload=>{await handleRoomUpdate(payload.new);})
      .on("broadcast",{event:"next-question-request"},async({payload})=>{
        // Any player can request the next question, but only the host changes
        // the shared room row. This keeps every device on the same question.
        if(room&&room.host_id===userId&&room.status==="playing"&&Number(payload?.question)===Number(room.current_question)){
          await advanceQuestion();
        }
      })
      .subscribe((status)=>{if(status==="SUBSCRIBED")refreshRoomState();});
    await refreshPlayers();
    if(window.__bbRosterPoll)clearInterval(window.__bbRosterPoll);
    window.__bbRosterPoll=setInterval(()=>{if(room?.id)refreshPlayers()},3000);
    if(roomPollHandle)clearInterval(roomPollHandle);
    roomPollHandle=setInterval(refreshRoomState,1000);
    $("start-game").classList.toggle("hidden",room.host_id!==userId);
    $("leave-room").textContent=room.host_id===userId?"Exit lobby & close battle":"Exit lobby";
    $("lobby-message").textContent=room.host_id===userId?"You're the host. Start when at least 2 players have joined.":"Waiting for the host to start the battle…";
    if(room.status==="playing")await handleRoomUpdate(room);
  }
  async function refreshRoomState(){
    if(!room?.id||!sb)return;
    try{
      const {data,error}=await sb.from("bb_rooms").select("*").eq("id",room.id).maybeSingle();
      if(error)throw error;
      if(data)await handleRoomUpdate(data);
    }catch(error){console.warn("Room sync:",error.message)}
  }
  async function refreshPlayers(){
    if(!room)return;
    const {data,error}=await sb.from("bb_players").select("*").eq("room_id",room.id).order("joined_at");
    if(error){console.error(error);return}players=data||[];
    const render=(id,team)=>{const list=$(id);const members=players.filter(p=>p.generation===team);list.innerHTML=members.length?"":'<p class="empty">Waiting for players…</p>';members.forEach(p=>{const el=document.createElement("span");el.className="player-chip"+(p.user_id===userId?" me":"");el.textContent=(p.user_id===userId?"★ ":"")+p.nickname;list.appendChild(el)})};
    render("genz-players","genz");render("mill-players","millennial");
    $("genz-count").textContent=players.filter(p=>p.generation==="genz").length;
    $("mill-count").textContent=players.filter(p=>p.generation==="millennial").length;
    const spectators=players.filter(p=>p.generation==="spectator");
    $("spectator-list").textContent=spectators.length?"👀 Spectators: "+spectators.map(p=>p.nickname).join(", "):"";
        $("start-game").disabled=players.length<2;
  }
  async function copyInvite(){
    const url=new URL(location.href);url.searchParams.set("room",room.code);
    try{await navigator.clipboard.writeText(url.toString());toast("Invite link copied!")}catch{toast("Room code: "+room.code)}
  }
  async function startGame(){
    if(!room||room.host_id!==userId)return;

    const button=$("start-game");
    if(button)button.disabled=true;

    try{
      // Prepare the question pack before changing the room status.
      const prep=await sb.rpc("bb_prepare_round",{p_room_id:room.id});
      if(prep.error)throw prep.error;

      // Update the room and request the updated row in the same operation.
      const {data:updatedRoom,error}=await sb
        .from("bb_rooms")
        .update({
          status:"playing",
          current_question:0,
          question_started_at:new Date().toISOString()
        })
        .eq("id",room.id)
        .eq("host_id",userId)
        .eq("status","waiting")
        .select("*")
        .maybeSingle();

      if(error)throw error;

      let startedRoom=updatedRoom;

      // If another request or Realtime update started the room first,
      // fetch its current state rather than trying to prepare it again.
      if(!startedRoom){
        const {data:latestRoom,error:fetchError}=await sb
          .from("bb_rooms")
          .select("*")
          .eq("id",room.id)
          .single();

        if(fetchError)throw fetchError;
        if(latestRoom.status!=="playing"){
          throw new Error("Room could not be started. Please refresh and try again.");
        }
        startedRoom=latestRoom;
      }

      Object.assign(room,startedRoom);

      // Do not depend on Realtime to move the host to Question 1.
      if(currentQuestion!==0){
        currentQuestion=0;
        await renderQuestion();
      }
      startHostClock();

    }catch(error){
      console.error("Start battle error:",error);
      toast("Could not start battle: "+(error.message||String(error)));
    }finally{
      // Keep the button disabled once the room has started.
      if(button&&room&&room.status==="waiting")button.disabled=false;
    }
  }
  async function handleRoomUpdate(next){
    if(!next||!room)return;
    const previousStatus=room.status;
    const previousQuestion=room.current_question;
    const previousStarted=room.question_started_at;
    room={...room,...next};
    if(room.status==="closed"){
      clearInterval(timerHandle);clearInterval(hostAdvanceHandle);clearInterval(roomPollHandle);
      if(window.__bbRosterPoll)clearInterval(window.__bbRosterPoll);
      if(channel){await sb.removeChannel(channel);channel=null;}
      localStorage.removeItem(ACTIVE_ROOM_KEY);room=null;players=[];currentQuestion=-1;
      history.replaceState({},"",location.pathname);show("home");toast("The host closed this lobby.");return;
    }
    if(room.status==="playing"){
      if(previousStatus!=="playing"||previousQuestion!==room.current_question||previousStarted!==room.question_started_at){
        currentQuestion=Number(room.current_question);
        if(currentQuestion>=0&&currentQuestion<10)await renderQuestion();
        else if(currentQuestion>=10)await showResults();
      }
      startHostClock();
      return;
    }
    if(room.status==="finished"){
      clearInterval(timerHandle);clearInterval(hostAdvanceHandle);
      if(previousStatus!=="finished")await showResults();
      return;
    }
    if(room.status==="waiting"){
      clearInterval(timerHandle);clearInterval(hostAdvanceHandle);
      if(previousStatus!=="waiting"){currentQuestion=-1;show("lobby");await refreshPlayers()}
    }
  }
  function ensureMultiplayerControls(){
    let bar=$("multiplayer-controls");
    if(!bar){
      bar=document.createElement("div");bar.id="multiplayer-controls";
      bar.style.cssText="display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap;margin:16px 0 8px";
      const next=document.createElement("button");next.id="game-next";next.type="button";next.className="btn btn-primary";next.textContent="Next question →";next.disabled=true;
      next.addEventListener("click",requestNextQuestion);
      const skip=document.createElement("button");skip.id="game-skip-button";skip.type="button";skip.className="btn btn-ghost";skip.textContent="Skip question";
      skip.addEventListener("click",skipCurrentQuestion);
      const exit=document.createElement("button");exit.id="game-exit-button";exit.type="button";exit.className="text-button";exit.textContent="Exit battle";
      exit.addEventListener("click",leaveBattle);
      bar.append(next,skip,exit);
      $("waiting-copy").insertAdjacentElement("afterend",bar);
    }
    const next=$("game-next"),skip=$("game-skip-button"),exit=$("game-exit-button");
    if(next){next.textContent=currentQuestion===9?"See results ↗":"Next question →";}
    if(skip)skip.disabled=answered||skipped;
    if(exit)exit.textContent=room?.host_id===userId?"Exit & close battle":"Exit battle";
  }
  function setMultiplayerNextReady(ready){
    ensureMultiplayerControls();
    const button=$("game-next");
    if(!button)return;
    button.disabled=!ready;
    button.textContent=currentQuestion===9?"See results ↗":"Next question →";
  }
  async function requestNextQuestion(){
    if(!room||room.status!=="playing")return;
    if(!answered&&!skipped){toast("Answer or skip this question, or wait for the timer to end.");return}
    const button=$("game-next");if(button)button.disabled=true;
    if(room.host_id===userId){
      await advanceQuestion();
      return;
    }
    if(!channel){if(button)button.disabled=false;toast("Still connecting to the battle. Try again.");return}
    try{
      const result=await channel.send({type:"broadcast",event:"next-question-request",payload:{question:Number(room.current_question)}});
      if(result!=="ok")throw new Error("Could not send next-question request ("+result+").");
      if(button)button.textContent="Waiting for host…";
      toast("Next question requested.");
    }catch(error){if(button)button.disabled=false;toast(error.message||"Could not request the next question.")}
  }
  function skipCurrentQuestion(){
    if(!room||room.status!=="playing"||answered||skipped)return;
    skipped=true;lockAnswers("You skipped this question. Waiting for the next one…");
    const skip=$("game-skip-button");if(skip)skip.disabled=true;
  }
  async function leaveBattle(){
    if(!room)return;
    if(room.host_id===userId){
      if(!confirm("You are the host. Exiting will close the battle for everyone. Continue?"))return;
      await closeRoom();
    }else{
      if(!confirm("Leave this battle? Your current answer will not be submitted."))return;
      await leaveRoom();
    }
  }
  async function renderQuestion(){
    clearInterval(timerHandle);answered=false;skipped=false;show("game");ensureMultiplayerControls();setMultiplayerNextReady(false);
    $("round-label").textContent=`ROUND ${String(currentQuestion+1).padStart(2,"0")} / 10`;
    $("question-progress").style.width=((currentQuestion+1)*10)+"%";
    $("question-category").textContent="LOADING QUESTION";
    $("question-text").textContent="Loading the next challenge…";
    $("answer-grid").innerHTML="";$("answer-feedback").textContent="";
    const {data:q,error}=await sb.rpc("bb_get_question",{p_room_id:room.id,p_question_index:currentQuestion});
    if(error){toast("Could not load question: "+error.message);return}
    if(!q){toast("Question not available. Please wait for sync.");return}
    $("question-category").textContent=q.category;$("question-text").textContent=q.prompt;
    resetLearning("game",q.question_id,"multiplayer",{room_id:room.id,question_index:currentQuestion});
    q.options.forEach((answer,index)=>{const b=document.createElement("button");b.className="answer-btn";b.textContent=String.fromCharCode(65+index)+".  "+answer;b.onclick=()=>submitAnswer(index,b);$("answer-grid").appendChild(b)});
    const started=new Date(room.question_started_at).getTime();
    seconds=Math.max(0,15-Math.floor((Date.now()-started)/1000));
    $("timer").textContent=seconds;$("waiting-copy").textContent="Choose quickly. Your team needs you.";
    ensureMultiplayerControls();await updateGameScores();
    setMultiplayerNextReady(false);
    timerHandle=setInterval(()=>{const elapsed=Math.floor((Date.now()-new Date(room.question_started_at).getTime())/1000);seconds=Math.max(0,15-elapsed);$("timer").textContent=seconds;if(seconds<=0){clearInterval(timerHandle);if(!answered)lockAnswers("Time's up!")}},250);
  }
  async function submitAnswer(index,button){
    if(answered||skipped)return;answered=true;clearInterval(timerHandle);ensureMultiplayerControls();
    [...$("answer-grid").children].forEach(b=>b.disabled=true);
    const {data,error}=await sb.rpc("bb_submit_answer",{p_room_id:room.id,p_question_index:currentQuestion,p_selected:index});
    if(error){answered=false;[...$("answer-grid").children].forEach(b=>b.disabled=false);toast("Could not submit answer: "+error.message);ensureMultiplayerControls();setMultiplayerNextReady(false);return}
    button.classList.add(data?.is_correct?"correct":"incorrect");
    $("answer-feedback").textContent=data?.is_correct?`🔥 Correct! +${data.points} points`:"Not quite — next one!";
    $("waiting-copy").textContent="Answer locked. You can move to the next question.";
    ensureMultiplayerControls();setMultiplayerNextReady(true);await updateGameScores();
  }
  function lockAnswers(message){
    answered=true;clearInterval(timerHandle);[...$("answer-grid").children].forEach(b=>b.disabled=true);
    const hintButton=$("game-hint-button");if(hintButton){hintButton.disabled=true;hintButton.textContent="Hints closed"}
    $("answer-feedback").textContent=message;$("waiting-copy").textContent="You can move to the next question when ready.";ensureMultiplayerControls();setMultiplayerNextReady(true);
  }
  async function updateGameScores(){
    const {data,error}=await sb.from("bb_players").select("*").eq("room_id",room.id);
    if(error)return;players=data||[];
    const total=team=>players.filter(p=>p.generation===team).reduce((n,p)=>n+(p.score||0),0);
    $("game-genz-score").textContent=total("genz");$("game-mill-score").textContent=total("millennial");
    const mine=players.find(p=>p.user_id===userId);$("my-score").textContent=mine?.score||0;
    const {count}=await sb.from("bb_answers").select("*",{count:"exact",head:true}).eq("room_id",room.id).eq("question_index",currentQuestion);
    $("answer-count").textContent=(count||0)+" answered";
  }
  async function advanceQuestion(){
    if(!room||room.host_id!==userId||room.status!=="playing"||advanceInProgress)return;
    advanceInProgress=true;
    const expected=Number(room.current_question),next=expected+1;
    try{
      let query=sb.from("bb_rooms").update(next>=10?{status:"finished",current_question:10}:{current_question:next,question_started_at:new Date().toISOString()}).eq("id",room.id).eq("status","playing").eq("current_question",expected);
      const {data,error}=await query.select("*").maybeSingle();
      if(error)throw error;
      if(data)await handleRoomUpdate(data);else await refreshRoomState();
    }catch(error){console.error("Advance question:",error);toast("Could not advance question: "+error.message)}
    finally{advanceInProgress=false}
  }
  function startHostClock(){
    if(!room||room.host_id!==userId||room.status!=="playing"||hostAdvanceHandle)return;
    hostAdvanceHandle=setInterval(()=>{
      if(!room||room.status!=="playing"||advanceInProgress)return;
      const started=new Date(room.question_started_at).getTime();
      if(Number.isFinite(started)&&Date.now()-started>=15000)advanceQuestion();
    },250);
  }
  async function showResults(){
    clearInterval(timerHandle);clearInterval(hostAdvanceHandle);show("results");
    if(room?.host_id===userId){const final=await sb.rpc("bb_finalize_battle",{p_room_id:room.id});if(final.error)console.warn("Progression update:",final.error.message)}
    const {data,error}=await sb.from("bb_players").select("*").eq("room_id",room.id).order("score",{ascending:false});
    if(error){toast(error.message);return}players=data||[];
    const score=team=>players.filter(p=>p.generation===team).reduce((n,p)=>n+(p.score||0),0);
    const gz=score("genz"),mi=score("millennial");
    $("final-genz-score").textContent=gz;$("final-mill-score").textContent=mi;
    const winner=gz===mi?"IT'S A TIE!":gz>mi?"GEN Z WINS!":"MILLENNIALS WIN!";
    $("winner-title").textContent=winner;$("winner-emoji").textContent=gz===mi?"🤝":"🏆";
    $("winner-subtitle").textContent=gz===mi?"Nobody can claim the crown today.":"The group chat will never hear the end of this.";
    await loadProgress();
    const mvp=players[0];$("mvp-name").textContent=mvp?mvp.nickname:"No MVP";$("mvp-detail").textContent=mvp?`${mvp.score} points • ${mvp.generation==="genz"?"Gen Z":mvp.generation==="millennial"?"Millennial":"Spectator"}`:"";
    const board=$("final-players");board.innerHTML="";board.style.cssText="display:flex;flex-direction:column;align-items:stretch;gap:7px;margin:18px 0";
    const heading=document.createElement("h2");heading.textContent="MATCH LEADERBOARD";heading.style.cssText="grid-column:1/-1;margin:0 0 8px;font-size:1rem;letter-spacing:.08em";board.appendChild(heading);
    players.forEach((p,i)=>{
      const row=document.createElement("div");row.className="final-player-row";
      row.style.cssText="display:grid;grid-template-columns:34px minmax(0,1fr) auto;gap:10px;align-items:center;padding:11px 12px;margin:6px 0;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.045);width:100%;box-sizing:border-box";
      const rank=document.createElement("b");rank.textContent=String(i+1)+".";rank.style.cssText="opacity:.75";
      const identity=document.createElement("div");identity.style.cssText="display:flex;flex-direction:column;gap:3px;min-width:0";
      const name=document.createElement("strong");name.textContent=p.nickname||"Player";name.style.cssText="overflow-wrap:anywhere";
      const team=document.createElement("small");team.textContent=p.generation==="genz"?"GEN Z":p.generation==="millennial"?"MILLENNIALS":"SPECTATOR";team.style.cssText="opacity:.7;font-size:.72rem;letter-spacing:.07em";
      identity.append(name,team);
      const points=document.createElement("strong");points.textContent=String(Number(p.score)||0)+" pts";points.style.cssText="white-space:nowrap";
      row.append(rank,identity,points);board.appendChild(row);
    });
    const exitButton=$("back-home");if(exitButton)exitButton.textContent="Exit lobby → Home";
  }
  async function rematch(){
    if(room.host_id!==userId){toast("Ask the host to start a rematch.");return}
    const {error}=await sb.rpc("bb_rematch",{p_room_id:room.id});
    if(error)toast(error.message);
  }
  async function shareResult(){
    const text=`🧠 BRAINROT BATTLE: ${$("winner-title").textContent}\nGen Z: ${$("final-genz-score").textContent} | Millennials: ${$("final-mill-score").textContent}\nCan you beat us? Room ${room.code}`;
    if(navigator.share){try{await navigator.share({title:"Brainrot Battle",text,url:location.href})}catch{}}
    else{try{await navigator.clipboard.writeText(text);toast("Results copied!")}catch{toast(text)}}
  }

  const ACHIEVEMENT_META={first_win:"🏆 First Win",hot_streak:"🔥 Hot Streak",unstoppable:"🚀 Unstoppable",meme_master:"🧠 Meme Master",speed_demon:"⚡ Speed Demon",comeback_king:"👑 Comeback King"};
  async function loadProgress(){
    if(!sb||!userId)return;
    const [{data:stats},{data:achievements}]=await Promise.all([sb.from("bb_player_stats").select("xp,current_win_streak,best_win_streak,total_wins").eq("user_id",userId).maybeSingle(),sb.from("bb_achievements").select("achievement_key").eq("user_id",userId)]);
    $("stat-xp").textContent=stats?.xp||0;$("stat-streak").textContent=stats?.current_win_streak||0;$("stat-best").textContent=stats?.best_win_streak||0;$("stat-wins").textContent=stats?.total_wins||0;
    const list=$("achievement-list");list.innerHTML="";const keys=(achievements||[]).map(a=>a.achievement_key);if(!keys.length){list.innerHTML='<span class="achievement-locked">No titles yet — start battling!</span>';return}keys.forEach(k=>{const el=document.createElement("span");el.className="achievement-chip";el.textContent=ACHIEVEMENT_META[k]||k;list.appendChild(el)});
  }
  async function loadDailyLeaderboard(){
    if(!sb)return;const today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});$("daily-date-label").textContent=today;
    const {data,error}=await sb.from("bb_daily_attempts").select("nickname,score,correct_count").eq("challenge_date",today).order("score",{ascending:false}).order("completed_at",{ascending:true}).limit(10);
    const list=$("daily-leaderboard-list");list.innerHTML="";if(error||!data?.length){list.innerHTML='<p class="empty">No completed scores yet. Be the first!</p>';return}data.forEach((p,i)=>{const row=document.createElement("div");row.className="daily-rank";const name=document.createElement("span");name.textContent=`${i+1}. ${p.nickname} • ${p.correct_count}/10`;const score=document.createElement("b");score.textContent=p.score;row.append(name,score);list.appendChild(row)});
  }
  async function startDailyChallenge(){
    if(!sb||!userId){toast("Connecting… try again in a moment.");return}
    const nickname=($("nickname").value.trim()||$("review-name").value.trim()||"Player").slice(0,18);if(nickname.length<2){toast("Enter a nickname of at least 2 characters first.");$("nickname").focus();return}
    const {data,error}=await sb.rpc("bb_get_daily_challenge");if(error){toast("Daily challenge unavailable: "+error.message);return}
    dailyQuestions=data.questions||[];if(dailyQuestions.length!==10){toast("Daily question pack is not ready. Please contact the game host.");return}
    const today=new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});const {data:done}=await sb.from("bb_daily_attempts").select("score,correct_count").eq("challenge_date",today).eq("user_id",userId).maybeSingle();
    if(done){toast(`You already completed today's challenge: ${done.correct_count}/10. Come back tomorrow!`);return}
    const {data:prior,error:priorError}=await sb.from("bb_daily_answers").select("question_index,is_correct,points").eq("challenge_date",today).eq("user_id",userId);
    if(priorError){toast("Could not restore daily progress: "+priorError.message);return}
    const answeredSet=new Set((prior||[]).map(a=>a.question_index));dailyScore=(prior||[]).reduce((n,a)=>n+a.points,0);dailyCorrect=(prior||[]).filter(a=>a.is_correct).length;dailyIndex=0;while(dailyIndex<10&&answeredSet.has(dailyIndex))dailyIndex++;
    if(dailyIndex>=10){await loadDailyLeaderboard();toast("Today's challenge is already complete.");return}
    dailyDone=false;profile=profile||{};profile.nickname=nickname;show("daily");renderDailyQuestion();
  }
  function renderDailyQuestion(){
    const q=dailyQuestions[dailyIndex];if(!q)return;resetLearning("daily",q.question_id,"daily",{question_index:dailyIndex});$("daily-progress-label").textContent=`Question ${dailyIndex+1} of 10`;$("daily-progress").style.width=((dailyIndex+1)*10)+"%";$("daily-category").textContent=`${q.category} • ${q.difficulty.toUpperCase()}`;$("daily-question").textContent=q.prompt;$("daily-options").innerHTML="";$("daily-feedback").textContent="";$("daily-next").disabled=true;$("daily-next").textContent=dailyIndex===9?"Finish challenge ↗":"Next question →";q.options.forEach((a,i)=>{const b=document.createElement("button");b.className="answer-btn";b.textContent=String.fromCharCode(65+i)+".  "+a;b.onclick=()=>submitDailyAnswer(i,b);$("daily-options").appendChild(b)});$("daily-score-label").textContent=`Score: ${dailyScore}`;
  }
  async function submitDailyAnswer(index,button){
    [...$("daily-options").children].forEach(b=>b.disabled=true);const {data,error}=await sb.rpc("bb_submit_daily_answer",{p_question_index:dailyIndex,p_selected:index,p_nickname:profile.nickname});if(error){toast(error.message);[...$("daily-options").children].forEach(b=>b.disabled=false);return}
    if(data.is_correct){button.classList.add("daily-option-correct");dailyScore+=data.points;dailyCorrect++;$("daily-feedback").textContent="🔥 Correct! +100 points"}else{$("daily-feedback").textContent="Not quite — keep going!"}
    await showLearning("daily");
    $("daily-score-label").textContent=`Score: ${dailyScore}`;$("daily-next").disabled=false;if(dailyIndex===9){dailyDone=true;$("daily-next").textContent="See results ↗"}
  }
  async function nextDailyQuestion(){
    if(dailyIndex<9){dailyIndex++;renderDailyQuestion();return}
    show("daily-results");$("daily-final-score").textContent=`${dailyCorrect} / 10`;$("daily-final-xp").textContent=`+${dailyCorrect*5} XP`;$("daily-final-copy").textContent=dailyCorrect>=8?"Elite brainrot knowledge. See you tomorrow!":dailyCorrect>=5?"Solid run. Come back tomorrow and beat this score!":"Keep practising — a fresh challenge arrives tomorrow.";await loadProgress();await loadDailyLeaderboard();
  }

  async function startSoloPractice(){
    if(!sb||!userId){toast("Connecting… try again in a moment.");return}
    const nickname=($("nickname").value.trim()||$("review-name").value.trim()||"Player").slice(0,18);
    if(nickname.length<2){toast("Enter a nickname of at least 2 characters first.");$("nickname").focus();return}
    $("start-solo").disabled=true;
    try{
      const {data,error}=await sb.rpc("bb_solo_start",{p_nickname:nickname});
      if(error)throw error;
      soloSessionId=data.session_id;soloQuestions=data.questions||[];soloIndex=0;soloScore=0;soloCorrect=0;soloAnswered=false;soloCompleted=false;
      profile=profile||{};profile.nickname=nickname;
      if(soloQuestions.length!==10)throw new Error("The question bank needs at least 10 unique concepts.");
      renderSoloQuestion();
    }catch(e){toast("Could not start solo practice: "+e.message)}
    finally{$("start-solo").disabled=false}
  }
  function renderSoloQuestion(){
    const q=soloQuestions[soloIndex];if(!q)return;soloAnswered=false;show("solo");
    $("solo-progress-label").textContent=`Question ${soloIndex+1} of 10`;
    $("solo-round-label").textContent=`ROUND ${String(soloIndex+1).padStart(2,"0")} / 10`;
    $("solo-progress").style.width=((soloIndex+1)*10)+"%";
    $("solo-category").textContent=`${q.category} • ${String(q.difficulty).toUpperCase()}`;
    $("solo-question").textContent=q.prompt;$("solo-options").innerHTML="";$("solo-feedback").textContent="";
    resetLearning("solo",q.question_id,"solo",{session_id:soloSessionId,question_index:soloIndex});
    $("solo-next").disabled=true;$("solo-next").textContent=soloIndex===9?"See results ↗":"Next question →";
    $("solo-score").textContent=soloScore;
    q.options.forEach((answer,index)=>{const b=document.createElement("button");b.className="answer-btn";b.textContent=String.fromCharCode(65+index)+".  "+answer;b.onclick=()=>submitSoloAnswer(index,b);$("solo-options").appendChild(b)});
  }
  async function submitSoloAnswer(selected,button){
    if(soloAnswered)return;soloAnswered=true;[...$("solo-options").children].forEach(b=>b.disabled=true);
    const {data,error}=await sb.rpc("bb_solo_submit",{p_session_id:soloSessionId,p_question_index:soloIndex,p_selected:selected,p_nickname:profile.nickname});
    if(error){soloAnswered=false;[...$("solo-options").children].forEach(b=>b.disabled=false);toast("Could not submit answer: "+error.message);return}
    if(data.is_correct){button.classList.add("correct");soloScore=data.total_score;soloCorrect=data.correct_count;$("solo-feedback").textContent="🔥 Correct! +100 points"}
    else{$("solo-feedback").textContent="Not quite — keep going!";soloScore=data.total_score;soloCorrect=data.correct_count}
    await showLearning("solo");
    $("solo-score").textContent=soloScore;$("solo-next").disabled=false;
    if(data.complete){$("solo-next").textContent="See results ↗";soloCompleted=true}
  }
  let soloCompleted=false;
  async function nextSoloQuestion(){
    if(!soloAnswered)return;
    if(soloIndex<9){soloIndex++;renderSoloQuestion();return}
    if(!soloCompleted){toast("Finish all 10 answers to save this practice round.");return}
    show("solo-results");$("solo-final-score").textContent=`${soloCorrect} / 10`;
    const xp=soloCorrect*10;$("solo-final-xp").textContent=`+${xp} XP`;
    $("solo-final-copy").textContent=soloCorrect>=8?"Elite brainrot knowledge. You're cooking!":soloCorrect>=5?"Solid run. One more round could beat that score.":"Keep practising — every round makes you sharper.";
    $("solo-final-detail").textContent=`${soloScore} points • ${soloCorrect} correct answers`;
    await loadProgress();soloSessionId=null;soloQuestions=[];soloCompleted=false;
  }
  function exitSoloPractice(){
    if(soloAnswered&&soloCompleted){nextSoloQuestion();return}
    if(!confirm("Exit this practice round? Your unfinished round will not award XP."))return;
    soloSessionId=null;soloQuestions=[];soloIndex=0;soloScore=0;soloCorrect=0;soloAnswered=false;soloCompleted=false;show("home");
  }

  async function leaveOrCloseRoom(){
    if(room&&room.host_id===userId){await closeRoom();return;}
    await leaveRoom();
  }
  async function closeRoom(){
    if(!room||room.host_id!==userId)return;
    if(!confirm("Close this lobby for everyone? Players will be returned to the home screen."))return;
    const {error}=await sb.rpc("bb_close_room",{p_room_id:room.id});
    if(error){toast("Could not close lobby: "+error.message);return;}
    clearInterval(timerHandle);clearInterval(hostAdvanceHandle);clearInterval(roomPollHandle);
    if(window.__bbRosterPoll)clearInterval(window.__bbRosterPoll);
    if(channel){await sb.removeChannel(channel);channel=null;}
    localStorage.removeItem(ACTIVE_ROOM_KEY);
    room=null;players=[];currentQuestion=-1;
    await sendPresenceHeartbeat();
    history.replaceState({},"",location.pathname);show("home");toast("Lobby closed.");
  }
  async function leaveRoom(){
    clearInterval(timerHandle);clearInterval(hostAdvanceHandle);clearInterval(roomPollHandle);
    if(room&&sb){await sb.from("bb_players").delete().eq("room_id",room.id).eq("user_id",userId);if(channel)await sb.removeChannel(channel)}
    if(window.__bbRosterPoll)clearInterval(window.__bbRosterPoll);
    localStorage.removeItem(ACTIVE_ROOM_KEY);
    room=null;players=[];channel=null;currentQuestion=-1;await sendPresenceHeartbeat();history.replaceState({}, "",location.pathname);show("home");
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&room&&room.status==="playing")updateGameScores()});
  init();
})();