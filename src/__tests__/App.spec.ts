import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import App from '../App.vue'

describe('App', () => {
  it('mounts and renders the header', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('Z Route Redemption')
  })

  it('renders the editor section', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('Редактор текста')
  })

  it('renders the history column placeholder', () => {
    const wrapper = mount(App)
    expect(wrapper.text()).toContain('История')
  })
})
