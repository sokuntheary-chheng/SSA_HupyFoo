<script setup lang="ts">
import { onMounted, ref } from 'vue'

const API = 'http://localhost:3000'
const restaurants = ref<{ id: number; name: string; area: string }[]>([])
const message = ref('')

async function loadRestaurants() {
  try {
    const response = await fetch(`${API}/v1/restaurants`)
    if (!response.ok) throw new Error(`Request failed (${response.status})`)
    restaurants.value = (await response.json()).data
  } catch (error) {
    message.value = `Blocked: ${error instanceof Error ? error.message : String(error)}`
  }
}

async function login() {
  try {
    const response = await fetch(`${API}/v1/login?username=dara`, {
      method: 'POST',
      credentials: 'include',
    })
    if (!response.ok) throw new Error(`Login failed (${response.status})`)
    message.value = 'Logged in as dara'
  } catch (error) {
    message.value = `Login failed: ${error instanceof Error ? error.message : String(error)}`
  }
}

async function whoAmI() {
  try {
    const response = await fetch(`${API}/v1/me`, { credentials: 'include' })
    const result = await response.json()
    if (!response.ok) throw new Error(result.message ?? `Request failed (${response.status})`)
    message.value = `Current user: ${result.username}`
  } catch (error) {
    message.value = `Who am I? failed: ${error instanceof Error ? error.message : String(error)}`
  }
}

onMounted(loadRestaurants)
</script>

<template>
  <main>
    <h1>FoodHub</h1>
    <p>Restaurants from the FoodHub API</p>
    <ul v-if="restaurants.length">
      <li v-for="restaurant in restaurants" :key="restaurant.id">
        <strong>{{ restaurant.name }}</strong> ({{ restaurant.area }})
      </li>
    </ul>
    <p v-else-if="!message">Loading restaurants…</p>
    <div class="actions">
      <button @click="login">Log in as dara</button>
      <button @click="whoAmI">Who am I?</button>
    </div>
    <p role="status" aria-live="polite">{{ message }}</p>
  </main>
</template>

<style>
body {
  margin: 0;
  min-width: 320px;
  min-height: 100vh;
  background: #f4f7f5;
  color: #17241d;
  font-family: system-ui, sans-serif;
}

main {
  max-width: 42rem;
  margin: 4rem auto;
  padding: 2rem;
  background: white;
  border-radius: 1rem;
  box-shadow: 0 0.5rem 2rem #17241d14;
}

h1 {
  margin-bottom: 0.25rem;
  color: #176b45;
}

li {
  padding: 0.5rem 0;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

button {
  padding: 0.65rem 1rem;
  border: 0;
  border-radius: 0.5rem;
  background: #176b45;
  color: white;
  cursor: pointer;
  font: inherit;
}

button:hover {
  background: #105236;
}
</style>
