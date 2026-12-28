const { openTab } = require("../utils/nav");

Component({
  data: {
    selected: 0,
  },
  methods: {
    switchHome() {
      openTab("/pages/index/index");
    },
    switchMe() {
      openTab("/pages/me/index");
    },
  },
});
