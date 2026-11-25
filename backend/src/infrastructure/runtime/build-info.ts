const revision = process.env.SB_BUILD_REVISION;
const builtAt = process.env.SB_BUILD_AT;

// Os valores são fixados pelo Next no build, nunca inferidos do código em execução.
export const BUILD_INFO = Object.freeze({
  revision: revision && /^[a-f0-9]{40,64}$/.test(revision) ? revision : null,
  builtAt: builtAt && !Number.isNaN(Date.parse(builtAt)) ? builtAt : null,
});
