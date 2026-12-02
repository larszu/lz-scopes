// Mini Companion module for the tests of the LZ Scopes module host (#274). Uses the real
// @companion-module/base 1.x: a pretend camera that keeps its paint values in memory and reports
// them as variables, so a test can see an action arrive. No network.
const { InstanceBase, InstanceStatus, runEntrypoint } = require('@companion-module/base');

class MiniCam extends InstanceBase {
  async init(config) {
    this.config = config;
    this.cam = { iris: 128, blackR: 128, blackB: 128, gainR: 128, gainB: 128, detail: 0, awb: 0 };
    this.updateStatus(config.host ? InstanceStatus.Ok : InstanceStatus.BadConfig, config.host ? null : 'no host');
    const num = (id, label) => ({ type: 'number', id, label, min: 0, max: 255, default: 128 });
    this.setActionDefinitions({
      setIris: { name: 'Set Iris', options: [num('value', 'Iris')], callback: (a) => this.set({ iris: a.options.value }) },
      setBlack: { name: 'Set Black R/B', options: [num('r', 'Red'), num('b', 'Blue')], callback: (a) => this.set({ blackR: a.options.r, blackB: a.options.b }) },
      setGain: { name: 'Set Gain R/B', options: [num('r', 'Red'), num('b', 'Blue')], callback: (a) => this.set({ gainR: a.options.r, gainB: a.options.b }) },
      setDetail: {
        name: 'Detail',
        options: [{ type: 'dropdown', id: 'level', label: 'Level', default: '0', choices: [{ id: '0', label: 'Off' }, { id: '1', label: 'Low' }, { id: '2', label: 'Mid' }, { id: '3', label: 'High' }] }],
        callback: (a) => this.set({ detail: Number(a.options.level) }),
      },
      autoWhite: { name: 'Auto White Balance', options: [], callback: () => this.set({ awb: this.cam.awb + 1, gainR: 128, gainB: 128 }) },
      fail: { name: 'Always fails', options: [], callback: () => { throw new Error('mini cam says no'); } },
    });
    this.setFeedbackDefinitions({
      irisOpen: { type: 'boolean', name: 'Iris above', defaultStyle: {}, options: [num('above', 'Above')], callback: (f) => this.cam.iris > f.options.above },
    });
    this.setVariableDefinitions(Object.keys(this.cam).map((id) => ({ variableId: id, name: id })));
    this.setVariableValues({ ...this.cam });
  }

  set(patch) {
    Object.assign(this.cam, patch);
    this.setVariableValues(patch);
    this.checkFeedbacks('irisOpen');
  }

  async configUpdated(config) {
    this.config = config;
    this.updateStatus(config.host ? InstanceStatus.Ok : InstanceStatus.BadConfig, config.host ? null : 'no host');
  }

  getConfigFields() {
    return [
      { type: 'textinput', id: 'host', label: 'Camera address', width: 8, default: '' },
      { type: 'number', id: 'port', label: 'Port', width: 4, min: 1, max: 65535, default: 52381 },
      { type: 'secret-text', id: 'password', label: 'Password', width: 6, default: '' },
    ];
  }

  async destroy() {}
}

runEntrypoint(MiniCam, []);
