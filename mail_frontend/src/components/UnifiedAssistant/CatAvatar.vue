<template>
  <span class="cat-avatar" aria-hidden="true">
    <img src="/assistant-cat.png" alt="" draggable="false" />
  </span>
</template>

<style scoped>
.cat-avatar { display: block; position: relative; width: 100%; height: 100%; overflow: hidden; border-radius: 50%; background: #fff0df; }
.cat-avatar img { position: absolute; width: 145%; height: auto; max-width: none; left: -22.5%; top: -5%; pointer-events: none; user-select: none; }
</style>
