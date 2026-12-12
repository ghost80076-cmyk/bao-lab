const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const index = read("index.html");
const siteUI = read("js/site-ui.js");
const adminHTML = read("admin-wallet.html");
const memoryWorkbenchSource = read("js/memory-workbench-core.js");
assert(adminHTML.includes('src="js/character.js?v=12"'));
assert(adminHTML.includes('src="js/admin-character-publish.js?v=4"'));
assert(memoryWorkbenchSource.includes('data-summary-mode-notice'));
assert(siteUI.includes('js/world-state-cost.js?v=14'));
assert(siteUI.includes('js/provider-policy-guard.js?v=1'), 'policy circuit must load before hosted transport');
assert(siteUI.indexOf('js/provider-policy-guard.js?v=1') < siteUI.indexOf('js/credits-pilot.js?v=14'));
assert(index.includes('src="js/site-ui.js?v=282"'), 'story lifecycle loader must use refreshed site UI');
assert(siteUI.includes('js/narrative-settings.js?v=22'), 'long instruction restrictions must use the refreshed classifier');
assert(siteUI.includes('js/google-drive-sync.js?v=7'), 'Drive reconnect identity guard must use refreshed sync script');
assert(siteUI.includes('js/chat-tool-navigation.js?v=25'), 'tool search must use refreshed navigation');
assert(siteUI.includes('js/mobile-reading-layout.js?v=33'), 'mobile tools must use refreshed shortcuts');
assert(siteUI.includes('js/story-control-center.js?v=17'), 'story overview must use refreshed common controls');
assert(siteUI.includes('loadBAOScript("js/story-branches.js?v=8")'), 'reader positioning must use the refreshed branch script');
assert(index.includes('src="js/app.js?v=26"'));
assert(siteUI.includes('loadBAOOptionalGroup("chapter-memory"'), 'chapter workbench must not block story sends');
assert(siteUI.includes('loadBAOOptionalGroup("chapter-recall"'), 'optional recall must not block story sends');
assert(siteUI.indexOf('js/episodic-memory.js?v=6') < siteUI.indexOf('js/chapter-memory-recall.js?v=1'), 'chapter recall must follow knowledge resolver');
assert(siteUI.indexOf('js/chapter-memory-core.js?v=1') < siteUI.indexOf('js/memory-workbench-simplify.js?v=9'), 'chapter dependency must load before simplified workbench');
assert(siteUI.includes('js/full-story-memory-rebuild.js?v=6'));
const appSource = read("js/app.js");
const bridge = read("js/global-bridge.js");
const helper = read("js/helper-api-routing.js");
const repairs = read("js/state-tracker-repairs.js");
const storyTools = read("js/story-tools.js");
const storyControlCenter = read("js/story-control-center.js");
const chatShellFix = read("js/chat-shell-fix.js");
const chatToolNavigation = read("js/chat-tool-navigation.js");
const playerShellV2 = read("js/player-shell-v2.js");
const quickStartMode = read("js/quick-start-mode.js");

const position = (source, token, label = token) => {
  const value = source.indexOf(token);
  assert.ok(value >= 0, `missing ${label}`);
  return value;
};

const increasing = (source, tokens, label) => {
  let previous = -1;
  for (const token of tokens) {
    const current = position(source, token, `${label}: ${token}`);
    assert.ok(current > previous, `${label} order changed around ${token}`);
    previous = current;
  }
};

// Base globals must exist before site-ui starts its asynchronous extension chains.
increasing(index, [
  'src="js/storage.js?v=13"',
  'src="js/story-history-core.js?v=2"',
  'src="js/state.js?v=3"',
  'src="js/api.js',
  'src="js/helper-data.js?v=7"',
  'src="js/episodic-memory-core.js?v=12"',
  'src="js/memory-core.js',
  'src="js/chat.js',
  'src="js/character.js?v=11"',
  'src="js/app.js',
  // Install the base prompt before chat-markup can asynchronously wrap it.
  'src="js/character-ui.js?v=9"',
  'src="js/chat-markup.js?v=11"',
  'src="js/story-maintenance-lock.js?v=2"',
  'src="js/site-ui.js'
], "core script");

// World-state chain: the bridge must install its guards before world modules.
increasing(siteUI, [
  'loadBAOScript("js/global-bridge.js?v=13")',
  'loadBAOScript("js/world-state.js?v=7")',
  'loadBAOScript("js/character-status.js?v=5")',
  'loadBAOScript("js/three-realms-cultivation-core.js?v=1")',
  'loadBAOScript("js/three-realms-event-profiles.js?v=6")',
  'loadBAOScript("js/three-realms-events-core.js?v=6")',
  'loadBAOScript("js/world-modules.js?v=12")',
  'loadBAOScript("js/character-status-templates.js?v=1")',
  'loadBAOScript("js/character-status-ui.js?v=14")',
  'loadBAOScript("js/world-state-hook.js?v=8")'
], "world-state extension");

// Story chain: story-tools is installed before prompt/cache orchestration and request lifecycle.
increasing(siteUI, [
  'loadBAOScript("js/storage-write-guard.js?v=5")',
  'loadBAOScript("js/story-tools.js?v=24")',
  'window.BAOEnsureStoryLibrary()',
  'loadBAOScript("js/context-pack-resume.js',
  'loadBAOScript("js/prompt-cache.js',
  'loadBAOScript("js/prompt-orchestrator.js',
  'loadBAOScript("js/episodic-memory.js',
  'then(() => worldModulesReady)',
  'loadBAOScript("js/three-realms-events.js?v=3")',
  'loadBAOScript("js/streaming-ui.js',
  'loadBAOScript("js/request-lifecycle.js?v=11")'
], "story extension");

// Stage capability must resolve before Reader Context / Player Shell consume it.
increasing(siteUI, [
  'loadBAOOptionalGroup("stage-capabilities", ["js/stage-capability-core.js?v=3", "js/stage-capability.js?v=3"])',
  'loadBAOScript("js/reader-context.js?v=7")',
  'loadBAOScript("js/bao-visual-ui.js?v=23")',
  'loadBAOScript("js/player-shell-v2.js?v=40")'
], "stage capability extension");

// Builder progressive disclosure must be active before readiness decorates the same surface.
increasing(siteUI, [
  'loadBAOScript("js/player-builder-v2.js?v=13")',
  'loadBAOScript("js/quick-start-mode.js?v=7")',
  'loadBAOScript("js/story-start-readiness-core.js")',
  'loadBAOScript("js/story-start-readiness.js?v=5")'
], "builder progressive disclosure");

assert.match(quickStartMode, /window\.BAOQuickSetup/);
assert.match(quickStartMode, /data-bao-setup="quick"/);
assert.match(quickStartMode, /data-bao-setup="advanced"/);
assert.match(quickStartMode, /App\.setStep\(view\.dataset\.baoSetup === 'quick' \? 4 : 1\)/);

assert.match(siteUI, /const STORY_LIBRARY_SRC = "js\/story-library\.js\?v=16"/);
assert.match(siteUI, /window\.BAOEnsureStoryLibrary = \(\) =>/);

// Modules without their own global idempotency guard currently rely on the loader;
// protect against accidentally adding a second loader while the wrapper design is unchanged.
assert.equal(
  siteUI.split('loadBAOScript("js/world-modules.js?v=12")').length - 1,
  1,
  "world-modules must be loaded exactly once by site-ui"
);
assert.equal(
  siteUI.split('loadBAOScript("js/story-tools.js?v=24")').length - 1,
  1,
  "story-tools must be loaded exactly once by site-ui"
);

// API / Chat wrappers that can be re-evaluated must keep their idempotency guards.
assert.match(bridge, /!Chat\.__baoContextPresentationGuard/);
assert.match(bridge, /Chat\.__baoContextPresentationGuard\s*=\s*true/);
assert.match(bridge, /!API\.__baoMemoryPresentationGuard/);
assert.match(bridge, /API\.__baoMemoryPresentationGuard\s*=\s*true/);
assert.match(bridge, /API\.wrapSend\("global-bridge:memory-presentation", memoryPresentationWrapper\)/);
assert.match(bridge, /return next\(config, cleaned, \.\.\.rest\)/);

assert.match(helper, /API\.__helperRoutePatched/);
assert.match(helper, /API\.__helperRoutePatched\s*=\s*true/);
assert.match(helper, /API\.wrapSend\("helper-api-routing:route", helperRouteWrapper\)/);
assert.match(helper, /return next\(effective, messages, \.\.\.rest\)/);

assert.match(repairs, /window\.BAOStateTrackerRepairs/);
assert.match(repairs, /API\.wrapSend\('state-tracker-repairs:presence-guard', stateTrackerWrapper\)/);
assert.match(repairs, /return await next\(config, guarded, \.\.\.rest\)/);
assert.match(repairs, /App\.wrapRenderChatShell\("state-tracker-repairs:schema", stateShellWrapper\)/);
assert.match(repairs, /return next\(\.\.\.args\)/);
assert.match(repairs, /App\.wrapRenderUIPanel\("state-tracker-repairs:decorate", statePanelWrapper\)/);
assert.match(repairs, /App\.wrapOpenCharacter\("state-tracker-repairs:schema", stateOpenWrapper\)/);
assert.match(repairs, /return await next\(\.\.\.args\)/);
assert.match(repairs, /if \(panel === 'npc'\) \{ decorateNPCPresence\(\); return result; \}/);
assert.match(repairs, /window\.BAOStateTrackerRepairs\s*=\s*\{/);

assert.match(storyTools, /App\.wrapRenderChatShell\("story-tools:inject", storyToolsShellWrapper\)/);
assert.match(storyTools, /next\(fresh\)/);
assert.match(storyTools, /setTimeout\(inject, 0\)/);

assert.match(storyControlCenter, /App\.wrapRenderChatShell\("story-control-center:entry", storyControlShellWrapper\)/);
assert.match(storyControlCenter, /window\.setTimeout\(injectEntry, 0\)/);
assert.match(storyControlCenter, /App\.wrapShowView\("story-control-center:entry", storyControlViewWrapper\)/);

assert.match(playerShellV2, /App\.wrapShowView\("player-shell-v2:navigation", playerShellViewWrapper\)/);
assert.match(playerShellV2, /dismissNavigationSurfaces\(\);/);
assert.match(playerShellV2, /syncNavigation\(view\);/);

assert.match(chatShellFix, /App\.wrapRenderChatShell\("chat-shell-fix:header", chatHeaderWrapper\)/);
assert.match(chatShellFix, /ensureChatHeader\(\);/);
assert.match(chatShellFix, /syncChatHeader\(\);/);

assert.match(chatToolNavigation, /App\.wrapRenderChatShell\("chat-tool-navigation:sync", toolNavigationShellWrapper\)/);
assert.match(chatToolNavigation, /watchSidebar\(\);/);
assert.match(chatToolNavigation, /schedule\(\);/);
assert.match(storyTools, /App\.wrapBuildSystemPrompt\("story-tools:context-pack", contextPackPromptWrapper\)/);
assert.match(storyTools, /if \(!pack\?\.playerConfirmed\) return base;/);
assert.match(storyTools, /append\(base,"memory",packPromptData\(pack\)\)/);


// Additional wrappers currently participating in API.send / App.sendMessage.
const costControl = read("js/cost-control.js");
const promptCache = read("js/prompt-cache.js");
const promptOrchestrator = read("js/prompt-orchestrator.js");
const sameModelStateMerge = read("js/same-model-state-merge.js");
const streamingUI = read("js/streaming-ui.js");
const creditsPilot = read("js/credits-pilot.js");
const requestLifecycle = read("js/request-lifecycle.js");
const worldStateHook = read("js/world-state-hook.js");
const chatAPISettings = read("js/chat-api-settings.js");
const modelRouting = read("js/model-routing.js");

assert.match(costControl, /API\.__budgetPatched/);
assert.match(costControl, /API\.__budgetPatched\s*=\s*true/);
assert.match(costControl, /const original\s*=\s*API\.send\.bind\(API\)/);

assert.match(promptCache, /Chat\.__memoryRequestGuardPatched/);
assert.match(promptCache, /Chat\.__memoryRequestGuardPatched\s*=\s*true/);
assert.match(promptCache, /API\.wrapSend\("prompt-cache:memory-request-guard", memoryRequestWrapper\)/);
assert.match(promptCache, /return await next\(\{ \.\.\.config, signal: controller\.signal \}, messages, \.\.\.rest\)/);

assert.match(promptOrchestrator, /App\.wrapBuildMessages\("prompt-orchestrator:rules", orchestratorWrapper\)/);
assert.match(promptOrchestrator, /const messages = await next\(config, request\)/);
assert.match(promptOrchestrator, /App\.__promptOrchestratorPatched\s*=\s*true/);

assert.match(sameModelStateMerge, /window\.BAOSameModelStateMerge/);
assert.match(sameModelStateMerge, /API\.wrapSend\('same-model-state-merge:main-story', sameModelStateWrapper\)/);
assert.match(sameModelStateMerge, /const result = await next\(effective, prepared, \.\.\.rest\)/);
assert.match(sameModelStateMerge, /window\.BAOSameModelStateMerge\s*=\s*\{/);

assert.match(appSource, /wrapSendMessage\(id, wrapper\)/);
assert.match(appSource, /wrapRenderChatShell\(id, wrapper\)/);
assert.match(appSource, /wrapRenderUIPanel\(id, wrapper\)/);
assert.match(appSource, /wrapOpenCharacter\(id, wrapper\)/);
assert.match(appSource, /wrapShowView\(id, wrapper\)/);
assert.match(appSource, /wrapBuildSystemPrompt\(id, wrapper\)/);
assert.match(appSource, /wrapBuildMessages\(id, wrapper\)/);
assert.match(streamingUI, /API\.__streamingUIPatched/);
assert.match(streamingUI, /API\.__streamingUIPatched\s*=\s*true/);
assert.match(streamingUI, /API\.wrapSend\("streaming-ui:main-story", streamingWrapper\)/);
assert.match(streamingUI, /return await next\(\{ \.\.\.config, stream: true, onDelta \}, messages, \.\.\.rest\)/);
assert.match(streamingUI, /App\.wrapSendMessage\("streaming-ui:committed-paint", committedPaintWrapper\)/);
assert.match(streamingUI, /App\.wrapRenderChatShell\("streaming-ui:committed-paint", shellCommittedPaintWrapper\)/);
assert.match(streamingUI, /const result = next\(\.\.\.args\)/);

assert.match(creditsPilot, /window\.BAOCreditsPilot/);
assert.match(creditsPilot, /API\.wrapSend\("credits-pilot:hosted-transport", hostedCreditsWrapper\)/);
assert.match(creditsPilot, /return next\(config, messages, \.\.\.rest\)/);
assert.match(creditsPilot, /window\.BAOCreditsPilot\s*=\s*Object\.freeze\(\{/);

assert.match(requestLifecycle, /App\.__requestLifecyclePatched/);
assert.match(requestLifecycle, /App\.__requestLifecyclePatched\s*=\s*true/);
assert.match(requestLifecycle, /App\.wrapSendMessage\("request-lifecycle:pending", requestLifecycleWrapper\)/);
assert.match(requestLifecycle, /return await settlement/);

assert.match(worldStateHook, /App\.__worldStateHooked/);
assert.match(worldStateHook, /App\.__worldStateHooked\s*=\s*true/);
assert.match(worldStateHook, /App\.wrapSendMessage\("world-state-hook:after-turn", worldStateWrapper\)/);
assert.match(worldStateHook, /await next\(\.\.\.args\)/);

assert.match(chatAPISettings, /window\.BAOChatAPISettings/);
assert.match(chatAPISettings, /App\.wrapSendMessage\("chat-api-settings:connection-gate", sendGateWrapper\)/);
assert.match(chatAPISettings, /return next\(\.\.\.args\)/);
assert.match(chatAPISettings, /App\.wrapRenderChatShell\("chat-api-settings:entries", chatApiShellWrapper\)/);
assert.match(chatAPISettings, /const result = next\(\.\.\.args\)/);
assert.match(chatAPISettings, /window\.BAOChatAPISettings\s*=\s*\{/);

assert.match(
  modelRouting,
  /loadExtra\("js\/helper-api-routing\.js\?v=\d+"\)/,
  "model-routing must continue to load helper-api-routing"
);
assert.match(
  worldStateHook,
  /'js\/state-tracker-repairs\.js(?:\?v=\d+)?'/,
  "world-state-hook must continue to load state-tracker-repairs"
);

assert(siteUI.includes("js/story-persona-manager.js?v=22"), "preferred persona must load refreshed manager");
assert.ok(siteUI.indexOf("three-realms-story-actor-pack.js") < siteUI.indexOf("story-persona-manager.js"), "Three Realms archetypes must load before the character picker");

console.log("frontend-extension-contract: load order and wrapper guards ok");

assert.ok(siteUI.indexOf('js/request-ledger.js?v=3') > siteUI.indexOf('js/story-control-center.js?v='), 'ledger scopes wrap the completed story-control chain');
assert.match(read("js/api.js"), /request-ledger:lifecycle/);
assert.match(read("js/api.js"), /request-ledger:dispatch/);
